import type { Content } from '../content/schema.js';
import { getArt, getFaction, getItem, getManual } from '../content/lookup.js';
import { siteAt } from '../world/generate.js';
import { parseCommand, type Command } from './commands.js';
import { Ctx } from './context.js';
import { shopStock } from './equipment.js';
import { contentFor } from './family.js';
import type { GameState } from './state.js';
import { heartOptions } from './heart.js';
import { creationOptions } from './create.js';
import { routesFrom } from './travel.js';
import { attackArts } from './character.js';
import { npcsHere } from './npc.js';
import { dialogueTopics } from './dialogue.js';

/**
 * 번호 인자를 받는 명령에서, 번호 대신 쓸 수 있는 이름 목록 (번호 순).
 * UI 가 Tab 자동완성과 "이름 → 번호" 변환에 쓴다. 상태를 바꾸지 않는다.
 */
export function argOptions(s: GameState, raw: Content, type: Command['type']): string[] {
  const c = contentFor(s, raw);
  const p = s.player;
  switch (type) {
    case 'talk':
    case 'recruit':
    case 'marry':
    case 'disciple':
      return npcsHere(s).map((npc) => npc.name);
    case 'dismiss':
      return p.companions.map(
        ({ npcId }) => s.npcs.find((n) => n.id === npcId && n.alive)?.name ?? '',
      );
    case 'attack':
      if (!s.combat) return [];
      return s.combat.enemies.length > 1
        ? s.combat.enemies.map((enemy) => (enemy.hp > 0 ? enemy.snapshot.name : ''))
        : attackArts(p, c).map(({ art }) => art.name);
    case 'train':
      return p.arts.map((a) => getArt(c, a.id).name);
    case 'use':
    case 'equip':
    case 'sell':
      return p.inventory.map((x) => getItem(c, x.id).name);
    case 'decode':
    case 'appraise':
      return p.manuals.map((m) => getManual(c, m.manualId).name);
    case 'learn':
      return p.sect
        ? getFaction(c, p.sect.factionId).teachings.map((t) => getArt(c, t.artId).name)
        : [];
    case 'buy': {
      const site = siteAt(s.world, p.x, p.y);
      return site?.kind === 'town' ? shopStock(new Ctx(s, c), site).map((it) => it.name) : [];
    }
    case 'unequip':
      return ['무기', '호신구', '장신구'];
    case 'travel':
      return routesFrom(s, c).map((r) => r.site.name);
    case 'heart':
      return heartOptions(p, c).map((a) => a.name);
    case 'create':
      return creationOptions(new Ctx(s, raw)).map(({ art }) => art.name);
    default:
      return [];
  }
}

const verbType = (verb: string): Command['type'] | null => parseCommand(verb)?.type ?? null;

function dialogueArgIndex(names: readonly string[], token: string): number {
  if (/^\d+$/.test(token)) return Number(token) - 1;
  const needle = token.toLowerCase();
  const matches = names.map((name, index) => ({ name: name.toLowerCase(), index }));
  const exact = matches.filter(({ name }) => name === needle);
  const found = exact.length ? exact : matches.filter(({ name }) => name.startsWith(needle));
  return found.length === 1 ? (found[0]?.index ?? -1) : -1;
}

/** Tab 자동완성: "수련 삼" → ["수련 삼재검"]. 인자 단계가 아니면 빈 배열. */
export function completeArg(s: GameState, c: Content, line: string): string[] {
  const m = /^(\s*\S+\s+)(.*)$/.exec(line);
  if (!m) return [];
  const [, head = '', partial = ''] = m;
  const type = verbType(head.trim());
  if (!type) return [];
  const dialogue = type === 'talk' ? /^(.*\S)(\s+)(\S*)$/.exec(partial) : null;
  if (dialogue) {
    const [, person = '', gap = '', topicPrefix = ''] = dialogue;
    const here = npcsHere(s);
    const npc =
      here[
        dialogueArgIndex(
          here.map(({ name }) => name),
          person,
        )
      ];
    if (npc) {
      const topics = dialogueTopics(npc, c)
        .map(({ name }) => name)
        .filter((name) => name.toLowerCase().startsWith(topicPrefix.toLowerCase()))
        .map((name) => `${head}${person}${gap}${name}`);
      if (topics.length) return topics;
    }
  }
  const hits = [...new Set(argOptions(s, c, type))].filter((n) => n && n.startsWith(partial));
  return hits.map((n) => head + n);
}

/**
 * 입력의 인자가 이름이면 번호로 바꾼다: "착용 청강검" → "착용 3".
 * 정확히 같은 이름이 먼저, 없으면 앞부분이 하나만 맞을 때. 못 찾으면 원문 그대로.
 */
export function resolveArgName(s: GameState, c: Content, line: string): string {
  const m = /^(\s*\S+)\s+(.+?)\s*$/.exec(line);
  if (!m) return line;
  const [, verb = '', arg = ''] = m;
  if (/^\d+$/.test(arg)) return line;
  const type = verbType(verb);
  if (!type || type === 'unequip') return line;
  if (type === 'talk') {
    const here = npcsHere(s);
    const names = here.map(({ name }) => name);
    const fullName = dialogueArgIndex(names, arg);
    if (fullName >= 0 && here[fullName]) return `${verb} ${fullName + 1}`;
    const parts = /^(.*\S)\s+(\S+)$/.exec(arg);
    if (!parts) return line;
    const [, person = '', topic = ''] = parts;
    const npcIndex = dialogueArgIndex(names, person);
    const npc = here[npcIndex];
    if (!npc) return line;
    const topicIndex = dialogueArgIndex(
      dialogueTopics(npc, c).map(({ name }) => name),
      topic,
    );
    return topicIndex >= 0
      ? `${verb} ${npcIndex + 1} ${topicIndex + 1}`
      : `${verb} ${npcIndex + 1} ${topic}`;
  }
  const names = argOptions(s, c, type);
  const confirmsPerson = type === 'recruit' || type === 'marry' || type === 'disciple';
  const confirmation = confirmsPerson ? /^(.*)\s+(확정|y|yes|confirm)$/i.exec(arg) : null;
  const name = confirmation?.[1] ?? arg;
  let index = names.indexOf(name);
  if (
    (type === 'attack' || confirmsPerson || type === 'dismiss') &&
    index >= 0 &&
    names.lastIndexOf(name) !== index
  )
    return line;
  if (index < 0) {
    const prefixed = names.flatMap((n, i) => (n.startsWith(name) ? [i] : []));
    if (prefixed.length === 1) index = prefixed[0] ?? -1;
  }
  const confirm = confirmation ? ' 확정' : '';
  return index >= 0 ? `${verb} ${index + 1}${confirm}` : line;
}
