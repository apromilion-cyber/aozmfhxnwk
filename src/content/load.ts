import { rawContent } from './sources.gen.js';
import { checkCondition, checkTemplate, TemplateError } from '../core/template.js';
import { zonesTouch } from './geometry.js';
import { ContentSchema, type Content, type Unlock } from './schema.js';

/** 원시 데이터를 스키마·참조 무결성 검증 후 반환. 실패 시 즉시 예외 (fail-fast). */
export function parseContent(raw: unknown): Content {
  const c = ContentSchema.parse(raw);
  assertUniqueIds('martialArts', c.martialArts);
  assertUniqueIds('regions', c.regions);
  assertUniqueIds('zones', c.zones);
  assertUniqueIds('backgrounds', c.backgrounds);
  assertUniqueIds('realms', c.realms);
  assertUniqueIds('enemies', c.enemies);
  assertUniqueIds('encounters', c.encounters);
  assertUniqueIds('factions', c.factions);
  assertUniqueIds('items', c.items);
  assertUniqueIds('manuals', c.manuals);
  assertUniqueIds('fortunes', c.fortunes);
  assertUniqueIds('tutorial', c.tutorial);
  assertUniqueIds('formations', c.formations);
  assertUniqueIds('patterns', c.patterns);
  assertUniqueIds('bondEvents', c.bondEvents);
  assertUniqueIds('topics', c.topics);
  assertUniqueIds('missions', c.missions);
  assertUniqueIds('facilities', c.facilities);
  assertUniqueIds('goods', c.goods);
  assertUniqueIds('archetypes', c.archetypes);
  assertUniqueIds('arcs', c.arcs);

  const artIds = new Set(c.martialArts.map((a) => a.id));
  const enemyIds = new Set(c.enemies.map((e) => e.id));
  const factionIds = new Set(c.factions.map((f) => f.id));
  const terrains = new Set(c.regions.map((r) => r.terrain));
  const ref = (ok: boolean, msg: string) => {
    if (!ok) throw new Error(`[content] 잘못된 참조: ${msg}`);
  };

  ref(artIds.has('bare_hand'), "martialArts 에 'bare_hand' 가 필요합니다");
  checkZones(c, ref);
  for (const g of c.goods)
    ref(
      c.zones.some((z) => z.id === g.origin),
      `goods.${g.id} → ${g.origin}`,
    );
  for (const b of c.backgrounds)
    for (const a of b.startingArts) ref(artIds.has(a), `backgrounds.${b.id} → ${a}`);
  for (const e of c.enemies) for (const a of e.arts) ref(artIds.has(a), `enemies.${e.id} → ${a}`);
  for (const e of c.encounters) {
    ref(e.minDanger <= e.maxDanger, `encounters.${e.id} minDanger > maxDanger`);
    if (e.kind === 'combat')
      for (const enemy of [e.enemyId, ...(e.reinforcements ?? [])])
        ref(enemyIds.has(enemy), `encounters.${e.id} → ${enemy}`);
    if (e.kind === 'combat' && e.triggers?.some((t) => t === 'revenge' || t === 'war'))
      ref(!!e.faction, `encounters.${e.id} 복수·전쟁 triggers 에는 faction 이 필요합니다`);
    if (e.kind === 'combat' && e.formation) {
      const formation = c.formations.find((f) => f.id === e.formation);
      const members = 1 + (e.reinforcements?.length ?? 0);
      ref(!!formation, `encounters.${e.id}.formation → ${e.formation}`);
      ref(members >= 2, `encounters.${e.id} 진법은 reinforcements 가 필요합니다`);
      ref((formation?.eye ?? 0) < members, `encounters.${e.id} 진안 자리가 무리 밖입니다`);
    }
  }
  for (const e of c.enemies) {
    if (!e.pattern) continue;
    const p = c.patterns.find((x) => x.id === e.pattern);
    ref(!!p, `enemies.${e.id}.pattern → ${e.pattern}`);
    if (!p) continue;
    const own = (a: string) => e.arts.includes(a);
    ref(own(p.big.art), `pattern ${p.id}.big.art ${p.big.art} 은(는) ${e.id} 의 무공이 아닙니다`);
    ref(p.big.minPhase <= p.phases.length, `pattern ${p.id}.big.minPhase 가 단계 수보다 큽니다`);
    p.phases.forEach((ph, i) => {
      ref(
        (ph.arts ?? []).every(own),
        `pattern ${p.id}.phases[${i}].arts 가 ${e.id} 의 무공이 아닙니다`,
      );
      ref(
        i === 0 || ph.below < (p.phases[i - 1]?.below ?? 1),
        `pattern ${p.id}.phases below 는 내림차순`,
      );
    });
  }
  for (const e of c.enemies)
    for (const g of e.gear) {
      const it = c.items.find((x) => x.id === g);
      ref(!!it && it.kind !== 'consumable', `enemies.${e.id}.gear → ${g} (장비여야 합니다)`);
    }
  for (const e of c.enemies)
    if (e.factionId) ref(factionIds.has(e.factionId), `enemies.${e.id} → ${e.factionId}`);
  for (const e of c.encounters)
    if (e.faction) ref(factionIds.has(e.faction), `encounters.${e.id} → ${e.faction}`);
  for (const f of c.factions) {
    for (const a of f.arts) ref(artIds.has(a), `factions.${f.id} → ${a}`);
    for (const other of Object.keys(f.relations))
      ref(factionIds.has(other) && other !== f.id, `factions.${f.id}.relations → ${other}`);
  }
  for (const f of c.factions) {
    for (const t of f.teachings) {
      ref(artIds.has(t.artId), `factions.${f.id}.teachings → ${t.artId}`);
      ref(t.rank < Math.max(1, f.ranks.length), `factions.${f.id}.teachings ${t.artId} rank 범위`);
    }
    if (f.join) ref(f.ranks.length > 0, `factions.${f.id} 입문 가능 문파는 ranks 필요`);
  }
  ref(c.balance.sectRankMerit[0] === 0, 'balance.sectRankMerit[0] 은 0 이어야 합니다');
  const manualIds = new Set(c.manuals.map((m) => m.id));
  const itemIds = new Set(c.items.map((i) => i.id));
  for (const m of c.manuals) ref(artIds.has(m.artId), `manuals.${m.id} → ${m.artId}`);
  const trialIds = new Set(c.realms.filter((r) => r.trial).map((r) => r.id));
  for (const fo of c.fortunes) {
    if (fo.wall) ref(trialIds.has(fo.wall), `fortunes.${fo.id}.wall → ${fo.wall}`);
    ref(fo.start in fo.nodes, `fortunes.${fo.id}.start → ${fo.start}`);
    for (const [nodeId, node] of Object.entries(fo.nodes)) {
      for (const ch of node.choices) {
        for (const o of [ch.success, ch.failure]) {
          if (!o) continue;
          const at = `fortunes.${fo.id}.${nodeId}`;
          if (o.goto) ref(o.goto in fo.nodes, `${at} goto → ${o.goto}`);
          if (o.winGoto) ref(o.winGoto in fo.nodes && !!o.combat, `${at} winGoto → ${o.winGoto}`);
          if (o.combat) ref(enemyIds.has(o.combat), `${at} combat → ${o.combat}`);
          if (o.learnArt) ref(artIds.has(o.learnArt), `${at} learnArt → ${o.learnArt}`);
          if (o.manual) ref(manualIds.has(o.manual.id), `${at} manual → ${o.manual.id}`);
          if (o.item) ref(itemIds.has(o.item), `${at} item → ${o.item}`);
          if (o.breakWall) ref(trialIds.has(o.breakWall), `${at} breakWall → ${o.breakWall}`);
        }
        if (ch.check) ref(!!ch.failure, `fortunes.${fo.id}.${nodeId} 판정 선택지는 failure 필요`);
        if (fo.saga) ref(!!ch.hint, `fortunes.${fo.id}.${nodeId} 사가 선택지는 hint 필요`);
      }
    }
    if (fo.saga) {
      const arc = c.arcs.find((a) => a.id === fo.saga!.arc);
      ref(!!arc && fo.saga.stage < arc.stages.length, `fortunes.${fo.id}.saga → ${fo.saga.arc}`);
      ref(fo.once, `fortunes.${fo.id} 사가 기연은 once`);
    }
  }
  // M14.4: 비경
  assertUniqueIds('delves', c.delves);
  const zoneIds = new Set(c.zones.map((z) => z.id));
  for (const d of c.delves) {
    const at = `delves.${d.id}`;
    if (d.zone) ref(zoneIds.has(d.zone), `${at}.zone → ${d.zone}`);
    const start = d.rooms[d.start];
    ref(start?.kind === 'entrance', `${at}.start → ${d.start} (입구 방이어야 합니다)`);
    ref(
      Object.values(d.rooms).some((r) => r.final),
      `${at}: 정복 표시(final) 방이 하나 이상 필요합니다`,
    );
    for (const [id, r] of Object.entries(d.rooms)) {
      const ra = `${at}.${id}`;
      for (const e of r.exits) ref(e.to in d.rooms, `${ra} exit → ${e.to}`);
      ref((r.kind === 'trap') === !!r.trap, `${ra}: trap 방과 trap 필드는 함께 써야 합니다`);
      ref(
        (r.kind === 'guardian') === !!r.guardian,
        `${ra}: guardian 방과 guardian 필드는 함께 써야 합니다`,
      );
      ref(
        (r.kind === 'treasure') === !!r.treasure,
        `${ra}: treasure 방과 treasure 필드는 함께 써야 합니다`,
      );
      if (r.final) ref(r.kind === 'treasure', `${ra}: final 은 보물 방에만`);
      if (r.guardian) ref(enemyIds.has(r.guardian), `${ra} guardian → ${r.guardian}`);
      const t = r.treasure;
      if (t?.learnArt) ref(artIds.has(t.learnArt), `${ra} learnArt → ${t.learnArt}`);
      if (t?.manual) ref(manualIds.has(t.manual.id), `${ra} manual → ${t.manual.id}`);
      if (t?.item) ref(itemIds.has(t.item), `${ra} item → ${t.item}`);
    }
    // 모든 방은 입구에서 닿고, 모든 방에서 입구로 돌아갈 수 있어야 한다 (탈출 말고도 걸어 나갈 길)
    const reach = (from: string, next: (id: string) => string[]) => {
      const seen = new Set([from]);
      const queue = [from];
      while (queue.length)
        for (const n of next(queue.shift() as string))
          if (!seen.has(n)) {
            seen.add(n);
            queue.push(n);
          }
      return seen;
    };
    const fwd = reach(d.start, (id) => d.rooms[id]?.exits.map((e) => e.to) ?? []);
    const back = reach(d.start, (id) =>
      Object.entries(d.rooms)
        .filter(([, r]) => r.exits.some((e) => e.to === id))
        .map(([k]) => k),
    );
    for (const id of Object.keys(d.rooms)) {
      ref(fwd.has(id), `${at}.${id}: 입구에서 닿지 않는 방`);
      ref(back.has(id), `${at}.${id}: 입구로 돌아갈 길이 없는 방`);
    }
  }
  // M14.5: 명승
  assertUniqueIds('landmarks', c.landmarks);
  const landmarkIds = new Set(c.landmarks.map((l) => l.id));
  for (const l of c.landmarks)
    if (l.zone) ref(zoneIds.has(l.zone), `landmarks.${l.id}.zone → ${l.zone}`);
  for (const f of c.fortunes)
    if (f.landmark) ref(landmarkIds.has(f.landmark), `fortunes.${f.id}.landmark → ${f.landmark}`);
  for (const e of c.encounters)
    if (e.landmark) ref(landmarkIds.has(e.landmark), `encounters.${e.id}.landmark → ${e.landmark}`);
  // M4: 계승
  const L = c.legacy;
  assertUniqueIds('legacy.endings', L.endings);
  assertUniqueIds('legacy.perks', L.perks);
  assertUniqueIds('legacy.modifiers', L.modifiers);
  assertUniqueIds('legacy.starts', L.starts);
  const realmIds = new Set(c.realms.map((r) => r.id));
  const endingIds = new Set(L.endings.map((e) => e.id));
  const checkUnlock = (at: string, u: Unlock | undefined) => {
    if (u?.realm) ref(realmIds.has(u.realm), `${at}.unlock.realm → ${u.realm}`);
    if (u?.ending) ref(endingIds.has(u.ending), `${at}.unlock.ending → ${u.ending}`);
  };
  for (const b of c.backgrounds) checkUnlock(`backgrounds.${b.id}`, b.unlock);
  ref(
    c.backgrounds.some((b) => !b.unlock),
    'backgrounds 에 처음부터 열린 출신이 하나 이상 필요합니다',
  );
  for (const e of L.endings) {
    if (e.require.minRealm) ref(realmIds.has(e.require.minRealm), `endings.${e.id} → realm`);
    if (e.require.rep) ref(factionIds.has(e.require.rep.faction), `endings.${e.id} → rep`);
  }
  ref(
    L.endings.some((e) => e.trigger === 'death'),
    'legacy.endings 에 death 엔딩이 필요합니다',
  );
  for (const p of L.perks) {
    checkUnlock(`perks.${p.id}`, p.unlock);
    for (const i of p.effect.items ?? []) ref(itemIds.has(i), `perks.${p.id} → ${i}`);
  }
  for (const m of L.modifiers) checkUnlock(`modifiers.${m.id}`, m.unlock);
  for (const st of L.starts) checkUnlock(`starts.${st.id}`, st.unlock);
  ref(
    L.starts.some((st) => st.id === 'hometown' && st.kind === 'default' && !st.unlock),
    "legacy.starts 에 잠기지 않은 default 시작점 'hometown' 이 필요합니다 (계승 없는 생애의 기본값)",
  );

  for (const t of ['평야', '산악', '강호', '사막', '밀림', '설원', '도시'] as const)
    ref(terrains.has(t), `지형 '${t}' 에 해당하는 지역이 없습니다`);
  ref(
    c.regions.some((r) => r.id === 'town' && r.terrain === '도시'),
    "regions 에 'town'(도시) 이 필요합니다",
  );
  ref(
    c.balance.realmSafeDanger.length === c.realms.length,
    'balance.realmSafeDanger 는 경지 수만큼 있어야 합니다',
  );
  ref(
    c.balance.tournamentFame.length === c.balance.tournamentSilver.length,
    'balance.tournamentFame 과 tournamentSilver 는 길이(라운드 수)가 같아야 합니다',
  );
  ref(c.balance.warDays[0] <= c.balance.warDays[1], 'balance.warDays 는 [최소, 최대]');
  for (const [slot, arr] of Object.entries(c.balance.npcGearChance))
    ref(
      arr.length === c.realms.length,
      `balance.npcGearChance.${slot} 는 경지 수만큼 있어야 합니다`,
    );
  ref(c.realms[0]?.expRequired === 0, 'realms[0].expRequired 는 0 이어야 합니다');
  for (let i = 1; i < c.realms.length; i++) {
    const prev = c.realms[i - 1];
    const cur = c.realms[i];
    ref(!!prev && !!cur && cur.expRequired > prev.expRequired, 'realms 는 expRequired 오름차순');
  }
  ref(
    c.worldText.hours.length === c.balance.ticksPerDay,
    'worldText.hours 는 ticksPerDay 개여야 합니다',
  );
  for (const a of c.arcs) {
    a.stages.forEach((st, i) => {
      const where = `arcs.${a.id}.stages[${i}]`;
      ref(
        st.resolve === undefined || i === a.stages.length - 1,
        `${where} resolve 는 마지막 단계만`,
      );
      if (st.found)
        ref(
          c.factions.some((f) => f.id === st.found && f.dormant),
          `${where}.found → ${st.found} (잠든 세력이어야 합니다)`,
        );
      const ok = new Set(['a', 'b', ...(st.resolve !== undefined ? ['winner', 'loser'] : [])]);
      for (const v of checkTemplate(st.text)) ref(ok.has(v), `${where}.text 모르는 변수 {${v}}`);
    });
  }
  checkTemplates(c, 'content');
  symmetrizeRelations(c);
  return c;
}

/** 모든 문자열의 템플릿 문법과 `when` 조건식을 검사한다 (core/template.ts) */
function checkTemplates(node: unknown, path: string): void {
  try {
    if (typeof node === 'string') checkTemplate(node);
    else if (Array.isArray(node)) node.forEach((x, i) => checkTemplates(x, `${path}[${i}]`));
    else if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) {
        if (k === 'when' && typeof v === 'string') checkCondition(v);
        else checkTemplates(v, `${path}.${k}`);
      }
    }
  } catch (err) {
    if (err instanceof TemplateError) throw new Error(`[content] ${path}: ${err.message}`);
    throw err;
  }
}

/** 세력 관계는 한쪽에만 적어도 된다. 양방향으로 채워 넣는다 (충돌 시 오류). */
function symmetrizeRelations(c: Content): void {
  for (const f of c.factions) {
    for (const [otherId, value] of Object.entries(f.relations)) {
      const other = c.factions.find((o) => o.id === otherId);
      if (!other) continue;
      const back = other.relations[f.id];
      if (back !== undefined && back !== value)
        throw new Error(`[content] 세력 관계 불일치: ${f.id}↔${otherId} (${value} vs ${back})`);
      other.relations[f.id] = value;
    }
  }
}

/** `data/` 의 콘텐츠를 읽어 검증한다. 파일 목록은 `sources.gen.ts`(npm run content:index)가 정한다. */
export function loadContent(): Content {
  return parseContent(rawContent);
}

/** 권역 (M14): 시작 권역 하나, 직사각형이 겹치지 않고 빈틈없이 한 장을 이루며 모두 이어져 있다 */
function checkZones(c: Content, ref: (ok: boolean, msg: string) => void): void {
  const zoneIds = new Set(c.zones.map((z) => z.id));
  ref(
    c.zones.filter((z) => z.start).length === 1,
    'zones 에 시작 권역(start)이 꼭 하나 있어야 합니다',
  );
  for (const r of c.regions)
    if (r.zone) ref(zoneIds.has(r.zone), `regions.${r.id}.zone → ${r.zone}`);
  for (const f of c.factions)
    if (f.zone) ref(zoneIds.has(f.zone), `factions.${f.id}.zone → ${f.zone}`);
  for (const z of c.zones)
    if (!z.start) ref(!!z.gate, `zones.${z.id}: 관문 이름(gate)이 필요합니다`);
  const w = Math.max(...c.zones.map((z) => z.x + z.width));
  const h = Math.max(...c.zones.map((z) => z.y + z.height));
  const cover = new Array<number>(w * h).fill(0);
  for (const z of c.zones)
    for (let y = z.y; y < z.y + z.height; y++)
      for (let x = z.x; x < z.x + z.width; x++) cover[y * w + x] = (cover[y * w + x] ?? 0) + 1;
  ref(
    cover.every((n) => n === 1),
    'zones 의 직사각형은 겹치지 않고 (0,0)부터 빈틈없이 한 장을 이루어야 합니다',
  );
  const seen = new Set([c.zones[0]?.id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const a of c.zones)
      if (!seen.has(a.id) && c.zones.some((b) => seen.has(b.id) && zonesTouch(a, b))) {
        seen.add(a.id);
        grew = true;
      }
  }
  ref(seen.size === c.zones.length, 'zones 는 모두 맞닿아 이어져 있어야 합니다');
}

function assertUniqueIds(kind: string, list: readonly { id: string }[]): void {
  const seen = new Set<string>();
  for (const { id } of list) {
    if (seen.has(id)) throw new Error(`[content] ${kind} 에 중복 id: ${id}`);
    seen.add(id);
  }
}
