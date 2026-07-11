/**
 * Deterministic fake provider for offline E2E / CI tests.
 * Must be selected explicitly via CREATIVE_WORKFLOW_PROVIDER=deterministic|fake|test
 * or setCreativeGenerationProviderForTests — never as a silent product fallback.
 *
 * Fixture copy is the Phase 1 HEAD baseline; only interface/async adaptation and
 * episode.extract_state_delta (ex-commit_state) step key differ for Phase 2.2.
 */

import type {
  CreativeGenerationInput,
  CreativeGenerationOutput,
  CreativeGenerationProvider,
} from "./types";

function baseTokens(stepKey: string): { prompt: number; completion: number } {
  const n = stepKey.length * 11;
  return { prompt: 40 + n, completion: 60 + n };
}

export class DeterministicCreativeProvider implements CreativeGenerationProvider {
  readonly kind = "deterministic" as const;

  async generate(input: CreativeGenerationInput): Promise<CreativeGenerationOutput> {
    return this.generateSync(input);
  }

  /** Sync helper retained for unit tests that do not need await. */
  generateSync(input: CreativeGenerationInput): CreativeGenerationOutput {
    const idea = (input.idea || "未命名想法").trim();
    const tokens = baseTokens(input.stepKey);
    const common = {
      promptAssetKey: `drama.creative.${input.stepKey}`,
      promptVersion: "v1",
      modelRoute: "fake/deterministic-v1",
      tokenPrompt: tokens.prompt,
      tokenCompletion: tokens.completion,
    };

    switch (input.stepKey) {
      case "intake.normalize":
        return {
          ...common,
          content: {
            artifactType: "ProjectIntent",
            idea,
            audience: "短剧新手观众",
            tone: "快节奏反转",
            constraints: ["不写低俗内容", "主角行动驱动"],
            targetEpisodes: 3,
          },
          contentText: `项目意图：${idea}`,
        };
      case "story.generate_candidates":
        return {
          ...common,
          content: {
            artifactType: "StoryKernelCandidates",
            candidates: [
              {
                id: "sk-a",
                title: `${idea}·身份反转`,
                engine: "隐藏身份逐步掉马甲",
                protagonistWant: "夺回被夺走的话语权",
                opposition: "垄断信息的对立阵营",
                method: "用被低估的专业能力破局",
                cost: "每揭一层身份就多一层风险",
                relationshipHeat: "信任与利用交替升级",
                endingDirection: "公开真相并重建规则",
              },
              {
                id: "sk-b",
                title: `${idea}·代价交易`,
                engine: "每一次胜利都要支付更高代价",
                protagonistWant: "保护唯一在乎的人",
                opposition: "用亲情勒索的对手",
                method: "用情报交换争取时间",
                cost: "自己的秘密被一点点买走",
                relationshipHeat: "盟友变成债主",
                endingDirection: "切断交易链并夺回主动",
              },
              {
                id: "sk-c",
                title: `${idea}·信息差猎杀`,
                engine: "谁先掌握完整证据谁赢",
                protagonistWant: "拼出完整证据链",
                opposition: "销毁证据的隐秘组织",
                method: "利用被忽视的旁证反推",
                cost: "知情者一个个消失",
                relationshipHeat: "同伴之间互相试探",
                endingDirection: "公开证据并改写权力结构",
              },
            ],
          },
        };
      case "characters.generate":
        return {
          ...common,
          content: {
            artifactType: "CharacterRelationshipGraph",
            characters: [
              {
                key: "char-protagonist",
                name: "林澈",
                role: "protagonist",
                surfaceGoal: "拿回被夺走的机会",
                deepNeed: "被真正看见",
                fear: "再次被利用后抛弃",
                secret: "掌握一份关键证据",
                method: "冷静布局",
                bottomLine: "不牺牲无辜者",
                voice: "短句、克制、反问",
                visual: "旧风衣、总是握紧手机",
              },
              {
                key: "char-antagonist",
                name: "沈舟",
                role: "antagonist",
                surfaceGoal: "维持信息垄断",
                deepNeed: "不被推翻",
                fear: "过去交易曝光",
                secret: "伪造过关键合同",
                method: "利诱与威胁并用",
                bottomLine: "绝不公开认错",
                voice: "礼貌却带刺",
                visual: "永远熨帖的西装",
              },
              {
                key: "char-ally",
                name: "周晓",
                role: "ally",
                surfaceGoal: "查清真相",
                deepNeed: "证明自己不是旁观者",
                fear: "帮错人",
                secret: "曾给沈舟送过匿名材料",
                method: "实地取证",
                bottomLine: "不编造证据",
                voice: "直接、急促",
                visual: "运动鞋、随身记录本",
              },
            ],
            relationships: [
              {
                from: "char-protagonist",
                to: "char-antagonist",
                surfaceRelation: "旧同事",
                hiddenRelation: "互相掌握把柄",
                powerBalance: -0.4,
                trustLevel: 0.2,
                knowledgeAsymmetry: "沈舟掌握更多公开资源，林澈掌握关键证据",
                currentPhase: "表面客套、暗中试探",
                secret: "两人共同经手过一份被改写的合同",
                tensionSource: "证据与权力",
                validFromEpisode: 1,
              },
              {
                from: "char-protagonist",
                to: "char-ally",
                surfaceRelation: "临时合作",
                hiddenRelation: "潜在信任同盟",
                powerBalance: 0.1,
                trustLevel: 0.55,
                knowledgeAsymmetry: "周晓不知道林澈有完整证据",
                currentPhase: "试探性合作",
                secret: "周晓曾间接帮过沈舟",
                tensionSource: "信息差",
                validFromEpisode: 1,
              },
            ],
          },
        };
      case "series.generate_episode_map":
        return {
          ...common,
          content: {
            artifactType: "EpisodeMap",
            episodeCount: 3,
            episodes: [
              {
                order: 1,
                title: "旧把柄",
                entryState: "林澈被排挤出局，手里只有半份证据",
                objective: "确认证据真伪并找到第一个证人",
                obstacle: "沈舟派人截断线索",
                turn: "证人临门失踪，却留下一条新线索",
                relationshipChange: "与周晓从陌生到勉强合作",
                promiseActions: [{ promiseKey: "P-01", action: "setup" }],
                irreversibleChange: "林澈决定公开追查，不再沉默",
                endingHook: "失踪证人的手机最后定位在沈舟公司",
                visualSetPiece: "雨夜天台对峙半份合同",
              },
              {
                order: 2,
                title: "交换条件",
                entryState: "定位指向沈舟公司，压力升级",
                objective: "潜入取回完整证据副本",
                obstacle: "沈舟用周晓的过往要挟",
                turn: "周晓选择站队林澈并交出自己的秘密",
                relationshipChange: "同盟信任上升，敌我界限清晰",
                promiseActions: [
                  { promiseKey: "P-01", action: "advance" },
                  { promiseKey: "P-02", action: "setup" },
                ],
                irreversibleChange: "沈舟撕破脸，开始直接打压",
                endingHook: "证据副本只有一半可读",
                visualSetPiece: "监控室里十秒对调 U 盘",
              },
              {
                order: 3,
                title: "公开规则",
                entryState: "半份可读证据被全城关注",
                objective: "拼出完整链并公开",
                obstacle: "沈舟提前放出混淆版本",
                turn: "林澈用被忽略旁证击穿混淆版本",
                relationshipChange: "权力反转，沈舟失势",
                promiseActions: [
                  { promiseKey: "P-01", action: "payoff" },
                  { promiseKey: "P-02", action: "payoff" },
                ],
                irreversibleChange: "旧规则被公开推翻",
                endingHook: "更大幕后仍未现身",
                visualSetPiece: "直播间证据拼图完成",
              },
            ],
            promises: [
              {
                promiseKey: "P-01",
                type: "mystery",
                setupText: "半份合同背后的改写者是谁",
                expectedPayoff: "公开完整证据链",
                dueWindowStart: 1,
                dueWindowEnd: 3,
              },
              {
                promiseKey: "P-02",
                type: "relationship",
                setupText: "周晓是否会背叛临时同盟",
                expectedPayoff: "周晓以行动站队",
                dueWindowStart: 2,
                dueWindowEnd: 3,
              },
            ],
            worldEntities: [
              { key: "loc-company", kind: "location", label: "沈舟公司" },
              { key: "loc-rooftop", kind: "location", label: "雨夜天台" },
              { key: "prop-contract", kind: "prop", label: "半份合同" },
              { key: "prop-usb", kind: "prop", label: "U盘副本" },
              { key: "faction-monopoly", kind: "faction", label: "信息垄断阵营" },
            ],
          },
        };
      case "episode.build_contract":
        return {
          ...common,
          content: {
            artifactType: "EpisodeContract",
            episodeOrder: 1,
            entryState: "林澈被排挤出局，手里只有半份证据",
            episodeObjective: "确认证据真伪并找到第一个证人",
            primaryConflict: "沈舟派人截断线索",
            requiredEvents: ["接触证人", "确认合同被改写", "获得新线索"],
            forbiddenEvents: ["完整证据一次公开", "沈舟直接落网"],
            relationshipShift: "与周晓建立试探性合作",
            informationChange: "林澈确认合同被人为改写",
            promiseActions: [{ promiseKey: "P-01", action: "setup" }],
            visualSetPiece: "雨夜天台对峙半份合同",
            endingChange: "决定公开追查",
            endingHookFunction: "定位落在沈舟公司，必须继续看",
            continuityConstraints: ["林澈尚未公开身份证据", "周晓信任未满"],
            targetDurationSec: 120,
          },
        };
      case "episode.plan_scenes":
        return {
          ...common,
          content: {
            artifactType: "ScenePlan",
            episodeOrder: 1,
            scenes: [
              {
                order: 1,
                location: "旧办公室",
                timeOfDay: "傍晚",
                characterRefs: ["char-protagonist"],
                objective: "复查半份合同",
                obstacle: "关键页被撕",
                visibleAction: "林澈把残页对着灯光对照",
                turn: "发现改写笔迹",
                outState: "确认有人动过合同",
              },
              {
                order: 2,
                location: "咖啡馆",
                timeOfDay: "夜",
                characterRefs: ["char-protagonist", "char-ally"],
                objective: "说服周晓帮忙找证人",
                obstacle: "周晓犹豫",
                visibleAction: "林澈把残页推过去但不松手",
                turn: "周晓同意只帮忙确认真伪",
                outState: "临时合作成立",
              },
              {
                order: 3,
                location: "雨夜天台",
                timeOfDay: "深夜",
                characterRefs: ["char-protagonist", "char-ally", "char-antagonist"],
                objective: "见到证人",
                obstacle: "证人被截走",
                visibleAction: "天台只剩证人手机和定位提示",
                turn: "定位指向沈舟公司",
                outState: "公开追查决心形成",
              },
            ],
          },
        };
      case "episode.draft_script":
        return {
          ...common,
          content: {
            artifactType: "EpisodeScript",
            episodeOrder: 1,
            title: "第1集 旧把柄",
            scenes: [
              {
                order: 1,
                heading: "1-1 旧办公室 内 傍晚",
                action: "林澈把半份合同摊在桌面上，指腹反复摩挲被撕开的毛边。",
                dialogue: [
                  { character: "林澈", line: "不是撕坏。是有人故意拿走了决定权那一页。" },
                ],
                visualAnchor: "残页透光露出改写笔迹",
              },
              {
                order: 2,
                heading: "1-2 咖啡馆 内 夜",
                action: "周晓坐到对面，视线先落在林澈始终按住的纸上。",
                dialogue: [
                  { character: "周晓", line: "你找我，就为了半张纸？" },
                  { character: "林澈", line: "为了证明这半张纸，曾经是完整的。" },
                  { character: "周晓", line: "我只帮你确认真伪。别把我拖进你的局。" },
                ],
                visualAnchor: "两人手指在同一页上短暂停住",
              },
              {
                order: 3,
                heading: "1-3 雨夜天台 外 深夜",
                action: "雨砸在铁栏上。证人不见，只剩一只还亮着的手机。",
                dialogue: [
                  { character: "周晓", line: "定位……沈舟公司。" },
                  { character: "林澈", line: "那就去他最不想被看见的地方。" },
                ],
                visualAnchor: "手机屏幕冷光映出公司名称",
              },
            ],
          },
          contentText: [
            "# 第1集 旧把柄",
            "",
            "## 1-1 旧办公室 内 傍晚",
            "林澈把半份合同摊在桌面上，指腹反复摩挲被撕开的毛边。",
            "林澈：不是撕坏。是有人故意拿走了决定权那一页。",
            "",
            "## 1-2 咖啡馆 内 夜",
            "周晓坐到对面，视线先落在林澈始终按住的纸上。",
            "周晓：你找我，就为了半张纸？",
            "林澈：为了证明这半张纸，曾经是完整的。",
            "周晓：我只帮你确认真伪。别把我拖进你的局。",
            "",
            "## 1-3 雨夜天台 外 深夜",
            "雨砸在铁栏上。证人不见，只剩一只还亮着的手机。",
            "周晓：定位……沈舟公司。",
            "林澈：那就去他最不想被看见的地方。",
          ].join("\n"),
        };
      case "episode.feedback":
        return {
          ...common,
          content: {
            artifactType: "CreativeFeedback",
            episodeOrder: 1,
            items: [
              {
                goal: "合同是否完成",
                evidence: "三场分别完成复查、结盟、新线索",
                severity: "info",
                recommendation: "可接受",
              },
              {
                goal: "关系是否变化",
                evidence: "周晓从拒绝到有限合作",
                severity: "info",
                recommendation: "保留",
              },
            ],
            overall: "ready_for_accept",
          },
        };
      case "episode.extract_state_delta":
        return {
          ...common,
          content: {
            artifactType: "StateDelta",
            episodeOrder: 1,
            entries: [
              {
                category: "fact",
                subjectType: "story",
                subjectId: "global",
                key: "contract_tampered",
                value: { confirmed: true },
              },
              {
                category: "knowledge",
                subjectType: "character",
                subjectId: "char-protagonist",
                key: "knows_company_location_clue",
                value: { location: "沈舟公司" },
              },
              {
                category: "relationship",
                subjectType: "pair",
                subjectId: "char-protagonist:char-ally",
                key: "phase",
                value: { phase: "试探性合作", trustLevel: 0.55 },
              },
            ],
            promiseUpdates: [{ promiseKey: "P-01", status: "open", setupEpisode: 1 }],
          },
        };
      case "export.build":
        return {
          ...common,
          content: {
            artifactType: "ExportPackage",
            formats: ["markdown", "json"],
            note: "built_from_accepted_versions",
          },
        };
      default:
        return {
          ...common,
          content: { artifactType: "Unknown", stepKey: input.stepKey, idea },
        };
    }
  }
}

export const deterministicCreativeProvider = new DeterministicCreativeProvider();
