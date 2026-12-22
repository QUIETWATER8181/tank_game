# -*- coding: utf-8 -*-
"""生成《原版数值底表_商店与改装.xlsx》。

数据来源：docs/原版数值原始数据.json（由 js/config.js + js/rework-config.js 导出）。
本脚本只整理现行原版值，不写推荐值、不改游戏运行期数据。
"""
import json
import os
import re
from pathlib import Path

import numpy as np
from PIL import Image
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter


ROOT = Path(__file__).resolve().parent.parent
DATA_PATH = ROOT / "docs" / "原版数值原始数据.json"
OUT_PATH = ROOT / "docs" / "原版数值底表_商店与改装.xlsx"

FONT = "Microsoft YaHei"
DARK = "173B32"
HEADER = "2F5D50"
ALT = "F4F7F5"
INPUT = "FFF2CC"
NOTE = "FFF8E1"
BORDER = "C9D1CC"
INK = "1F2933"

THIN = Side(style="thin", color=BORDER)
BORDER_ALL = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)


def fill(color):
    return PatternFill("solid", fgColor=color)


def style_cell(cell, *, header=False, input_col=False, alt=False, wrap=True):
    cell.font = Font(name=FONT, size=10, bold=header, color="FFFFFF" if header else INK)
    cell.alignment = Alignment(vertical="top", wrap_text=wrap)
    cell.border = BORDER_ALL
    if header:
        cell.fill = fill(HEADER)
    elif input_col:
        cell.fill = fill(INPUT)
    elif alt:
        cell.fill = fill(ALT)


def add_table_sheet(wb, name, title, note, headers, rows, widths, row_height=34):
    ws = wb.create_sheet(name)
    ws.sheet_view.showGridLines = False
    ncol = len(headers)
    last_col = get_column_letter(ncol)

    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=ncol)
    for c in range(1, ncol + 1):
        ws.cell(1, c).fill = fill(DARK)
    cell = ws.cell(1, 1, title)
    cell.font = Font(name=FONT, size=16, bold=True, color="FFFFFF")
    cell.alignment = Alignment(vertical="center", horizontal="left", indent=1)
    ws.row_dimensions[1].height = 30

    ws.merge_cells(start_row=2, start_column=1, end_row=2, end_column=ncol)
    for c in range(1, ncol + 1):
        ws.cell(2, c).fill = fill(NOTE)
    cell = ws.cell(2, 1, note)
    cell.font = Font(name=FONT, size=10, color="5A4A18")
    cell.alignment = Alignment(vertical="top", wrap_text=True)
    ws.row_dimensions[2].height = 46

    for c, header in enumerate(headers, 1):
        cell = ws.cell(4, c, header)
        style_cell(cell, header=True)
        cell.alignment = Alignment(vertical="center", horizontal="center", wrap_text=True)
    ws.row_dimensions[4].height = 34

    for r, row in enumerate(rows, 5):
        for c in range(1, ncol + 1):
            value = row[c - 1] if c - 1 < len(row) else None
            cell = ws.cell(r, c, value)
            style_cell(
                cell,
                input_col=("你的" in headers[c - 1]),
                alt=(r % 2 == 1),
            )
            if isinstance(value, (int, float)):
                cell.alignment = Alignment(vertical="top", horizontal="right", wrap_text=True)
                cell.number_format = "#,##0.###"
        ws.row_dimensions[r].height = row_height

    for i, width in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(i)].width = width

    ws.freeze_panes = "A5"
    if rows:
        ws.auto_filter.ref = f"A4:{last_col}{4 + len(rows)}"
    return ws


def add_info_sheet(wb, rows):
    ws = wb.create_sheet("00_说明")
    ws.sheet_view.showGridLines = False
    ws.column_dimensions["A"].width = 24
    ws.column_dimensions["B"].width = 118
    ws.merge_cells("A1:B1")
    ws["A1"] = "《钢铁征途》原版数值底表｜商店 / 改装 / 相关经济"
    ws["A1"].font = Font(name=FONT, size=18, bold=True, color="FFFFFF")
    ws["A1"].fill = fill(DARK)
    ws["A1"].alignment = Alignment(vertical="center", indent=1)
    ws.row_dimensions[1].height = 36
    for r, (key, value) in enumerate(rows, 3):
        a = ws.cell(r, 1, key)
        b = ws.cell(r, 2, value)
        a.font = Font(name=FONT, size=10, bold=True, color=DARK)
        b.font = Font(name=FONT, size=10, color=INK)
        a.alignment = Alignment(vertical="top", wrap_text=True)
        b.alignment = Alignment(vertical="top", wrap_text=True)
        a.fill = fill("E8F0EC")
        b.fill = fill("FBFCFB")
        a.border = BORDER_ALL
        b.border = BORDER_ALL
        ws.row_dimensions[r].height = 44 if len(str(value)) > 60 else 28
    return ws


def fmt_num(value):
    if isinstance(value, float):
        if abs(value - round(value)) < 1e-9:
            return int(round(value))
        return round(value, 4)
    return value


def compute_original_art_stats():
    text = (ROOT / "js" / "entities.js").read_text(encoding="utf-8")
    match = re.search(r"var tankSpriteDefinitions = \{([\s\S]*?)\};", text)
    defs = {}
    if match:
        for key in ("player", "enemy", "elite", "boss"):
            m = re.search(
                key + r":\s*\{[^}]*?scale:\s*([\d.]+)[^}]*?muzzleDistance:\s*(\d+)[^}]*?pixelated:\s*(true|false)",
                match.group(1),
                re.S,
            )
            if m:
                defs[key] = {
                    "scale": float(m.group(1)),
                    "muzzleDistance": int(m.group(2)),
                    "pixelated": m.group(3) == "true",
                }
    rows = []
    roles = {"player": "玩家", "enemy": "普通敌方", "elite": "精英", "boss": "BOSS"}
    for key in ("player", "enemy", "elite", "boss"):
        spec = defs.get(key, {"scale": None, "muzzleDistance": None, "pixelated": None})
        for layer in ("hull", "turret"):
            path = ROOT / "assets" / "images" / "tanks" / f"{key}-{layer}.png"
            im = Image.open(path).convert("RGBA")
            arr = np.asarray(im)
            mask = arr[..., 3] > 0
            ys, xs = np.nonzero(mask)
            visible = arr[mask]
            colors = len(np.unique(visible[:, :3], axis=0))
            alpha_vals = int(len(np.unique(arr[..., 3])))
            semi = int(((arr[..., 3] > 0) & (arr[..., 3] < 255)).sum())
            semi_pct = round(semi / max(1, int(mask.sum())) * 100, 1)
            rows.append([
                key, roles[key], layer,
                f"assets/images/tanks/{key}-{layer}.png",
                f"{im.width}×{im.height}",
                f"{int(xs.min())},{int(ys.min())}–{int(xs.max()) + 1},{int(ys.max()) + 1}",
                f"{int(xs.max() - xs.min() + 1)}×{int(ys.max() - ys.min() + 1)}",
                colors, alpha_vals, semi_pct,
                spec["scale"], spec["muzzleDistance"],
                "true" if spec["pixelated"] else "false",
            ])
    return rows


def flatten(prefix, value, out):
    if isinstance(value, dict):
        for key, child in value.items():
            flatten(f"{prefix}.{key}" if prefix else key, child, out)
    elif isinstance(value, list):
        if all(not isinstance(x, (dict, list)) for x in value):
            out.append((prefix, ", ".join(str(x) for x in value)))
        else:
            out.append((prefix, json.dumps(value, ensure_ascii=False)))
    else:
        out.append((prefix, value))


def main():
    data = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    shop = data["shop"]
    rw = data["rework"]
    eco = rw["economy"]
    wb = Workbook()
    wb.remove(wb.active)
    wb.properties.title = "钢铁征途 · 原版数值底表（商店 / 改装）"
    wb.properties.creator = "DeepSeek Harness"
    wb.properties.description = "现行原版数据，未含推荐值；黄色列为用户定值留白。"

    # ---------------------------------------------------------------- 00 说明
    add_info_sheet(wb, [
        ("生成日期 / 基线", "2026-12-22 深夜 · commit 3627ada · 数据来自现行源码，不是提案"),
        ("本表是什么", "原版商店、改装、挂机/战斗时长、每日排行奖励、环境变体占位、精英/BOSS 基础数值、原版坦克贴图规格。"),
        ("本表不是什么", "不含推荐值；不替用户定数值；不包含尚未接线的 P2/P3 候选贴图；P2/P3 仍在 tools/tank-redraw/out/，不是原版。"),
        ("当前改装结构", "原版没有“改装进化树”：只有 6 个场地技能（各 Lv.1–5）+ 1 个后勤扩容（Lv.0–4）的平面列表，见 02–04。"),
        ("当前商店结构", "商店界面仍用旧 Config.shop 价格表：强化 3 / 增益 5 / 道具 5 / 皮肤 8；重装经济只接了改装 / 挂机 / 排行。见 05–09。"),
        ("原版贴图", "现役 assets/images/tanks/ 为 512² RGBA；原版 4 套坦克贴图的颜色数 3,326–9,825、alpha 级数 84–170，有软边/抗锯齿/照片质感。P2 候选为 13–14 色、alpha 仅 0/255。详细数据见 13。"),
        ("怎么填写", "每张表的黄色列（表头含“你的”）是留白；直接填数字或文字。原值列保留作对照。总览见 01_待你定值。"),
        ("数据原始件", "docs/原版数值原始数据.json（Config.shop + ReworkConfig 的完整原始导出）；源码位置见 14_来源索引。"),
        ("工作表导航", "00 说明 · 01 待你定值 · 02 场地技能价格 · 03 等级加成 · 04 后勤扩容 · 05 强化 · 06 增益 · 07 道具 · 08 皮肤 · 09 皮肤数值 · 10 经济参考 · 11 环境变体占位 · 12 精英BOSS基础 · 13 原版贴图规格 · 14 来源索引"),
        ("口径提醒", "本表把“原版”= 当前仓库/当前线上版本的现行数据；B1–B22 已定稿，C 组仍未定；用户已说改装进化树和商店内容后面自己安排。"),
    ])

    # ---------------------------------------------------------------- 01 待你定值
    pending = [
        ["C2", "环境精英 / BOSS 变体", "6 个环境 ×（2 精英 + 1 BOSS）全部 placeholder；activeSkill=null、affix=null、affixes=[]；共用精英/BOSS 基础盘。", "11_环境变体占位；12_精英BOSS基础；js/rework-config.js environmentVariants", "名字 / 专属技能 / 词条 / 数值 / 是否沿用通用底盘", None, None],
        ["C5a", "改装进化树", "当前没有进化树：6 个场地技能（Lv.1–5）+ 1 个后勤扩容（Lv.0–4）平面升级；各技能解锁 1200，升级 900/1500/2100/2700。", "02_改装_场地技能；03_等级加成；04_后勤扩容", "节点 / 前置关系 / 每级价格 / 每级效果 / 是否保留旧等级", None, None],
        ["C5b", "商店重做 / 旧价格迁移", "现行仍是旧 Config.shop：强化 3、增益 5、道具 5、皮肤 8；价格、上限、效果见 05–09。", "05–09 表；js/config.js Config.shop", "商品增删、价格、上限、是否保留旧存档、是否迁移旧价格", None, None],
        ["B18", "皮肤数值加成", "8 款皮肤 healthPct / damagePct / speedPct 全部为 0，pending:true；结构已接通。", "09_皮肤数值加成；js/rework-config.js skinBonuses", "每款皮肤三项百分比（只允许纯数值）", None, None],
        ["C6", "赛季 / 日常任务", "未做；没有任务表 / 周期 / 奖励数据。", "无（待新增）", "任务列表、周期、奖励、上限", None, None],
        ["C7", "零件补给是否拆独立界面", "现位于商店界面：挂机 / 今日战斗 / 累计战斗；不是商品但当前在商店里。", "05_商店_强化 所在商店结构；10_经济参考", "拆 / 不拆，以及入口命名", None, None],
        ["C9", "BOSS HP 锁段 / 技能不重复", "提案未实现；现行 BOSS 阶段阈值 66% / 33%，五选三技能池；具体数值见 12。", "12_精英BOSS基础", "是否采纳；锁段规则 / 技能去重规则 / 数值", None, None],
        ["C3", "场地技能设施重画", "未开始；不是纯数值项，需要美术方案 / 验收。", "无（等方案）", "方案 / 验收口径", None, None],
        ["C4", "2D 战斗 HUD 整体改版", "未开始；需要方案 / 验收。", "无（等方案）", "方案 / 验收口径", None, None],
        ["C8", "联机 TURN / 断线重连 / 反作弊", "低优先；当前无 TURN，断线即出局，命中/移速等反作弊未做。", "docs/后续计划.md；docs/交接文档.md", "优先级与范围", None, None],
        ["C10", "3D 路线", "低优先；见 docs/后续计划.md；不要动第一关手感与河谷难度数值。", "docs/后续计划.md", "是否排期", None, None],
    ]
    add_table_sheet(
        wb, "01_待你定值",
        "01 · 需要你定值 / 给方案的项目（总览）",
        "黄色列留白。原版现状只抄现行数据，不是推荐值。C5a/C5b 对应你已说“后面自己安排”的改装进化树与商店内容。",
        ["编号", "事项", "原版现状", "原始数据位置", "需要你给什么", "你的定值 / 方案", "备注"],
        pending,
        [9, 22, 58, 36, 42, 28, 24],
        row_height=48,
    )

    # ---------------------------------------------------------------- 02 场地技能价格
    fs_cfg = eco["refit"]["fieldSkill"]
    field = rw["fieldSkills"]
    envs = {e["id"]: e["label"] for e in rw["environments"]}
    upgrade_costs = [fs_cfg["upgradeBaseCost"] + (lv - 1) * fs_cfg["upgradeCostStep"] for lv in range(1, fs_cfg["maxLevel"])]
    base_cost_summary = {
        "mechanicalAscension": "60",
        "undyingTotem": "主动 30 / 被动 85",
        "trumpCard": "斩击 10 / 领域 100",
        "voodooBullet": "激活 25，之后 2/秒",
        "paradiseMade": "70",
        "bitterWinter": "50",
    }
    base_effect_summary = {
        "mechanicalAscension": "回血 20%；护盾 +1；攻击 ×1.1；移速 ×1.1；攻速 ×1.2；弹速 ×1.1；对障碍 ×2",
        "undyingTotem": "主动：回血 10% + 护盾 1；被动：消耗 85 能量，50% 血量复活 + 3 秒无敌（每关一次）",
        "trumpCard": "斩击：伤害=子弹伤害×10%，长 360 / 半宽 90；领域：100 能量，30 秒",
        "voodooBullet": "激活 25；每秒耗 2 能量；毒 3 秒，最多 5 层，每层每秒 1%",
        "paradiseMade": "70 能量；持续 20 秒；传送冷却 2 秒；安全半径 90–240",
        "bitterWinter": "50 能量；构筑 3 秒 + 定身 2 秒 + 解冻 10 秒 = 15 秒；BOSS 冻结时长 ×0.5",
    }
    level_summary = {
        "mechanicalAscension": "每级：回血 +2%、攻击 +0.02、移速 +0.02、弹速 +0.02、攻速 +0.02",
        "undyingTotem": "每级：主动回血 +2%、复活血量 +3%、无敌 +0.25 秒",
        "trumpCard": "每级：斩击伤害 +1%、领域持续 +2 秒",
        "voodooBullet": "每级：毒耗能 -0.15/秒",
        "paradiseMade": "每级：持续 +1 秒、传送冷却 -0.1 秒",
        "bitterWinter": "无额外数值等级加成；仅每级耗能 -2 点",
    }
    rows = []
    for sid, skill in field.items():
        costs = [fs_cfg["unlockCost"]] + upgrade_costs
        rows.append([
            sid, skill["label"], envs.get(skill["environmentId"], skill["environmentId"]),
            *costs, fs_cfg["maxLevel"], fs_cfg["costReductionPerLevel"], sum(costs),
            base_cost_summary.get(sid, ""), base_effect_summary.get(sid, ""), level_summary.get(sid, ""),
            None, None,
        ])
    add_table_sheet(
        wb, "02_改装_场地技能",
        "02 · 场地技能改装：现行价格与基础效果（6 项）",
        "价格：Lv0 解锁 1200；Lv1→2 900、2→3 1500、3→4 2100、4→5 2700。每级耗能 -2 点为全局字段；密命王牌领域（100 能量）不享受减免。",
        ["技能ID", "名称", "对应环境", "解锁价", "Lv1→2", "Lv2→3", "Lv3→4", "Lv4→5", "满级", "每级耗能降低(点)", "从零到满总价", "基础耗能 / 触发", "基础效果摘要", "当前等级加成摘要", "你的定值", "备注"],
        rows,
        [22, 12, 12, 9, 9, 9, 9, 9, 7, 12, 13, 15, 48, 38, 24, 20],
        row_height=52,
    )

    # ---------------------------------------------------------------- 03 等级加成明细
    param_desc = {
        ("mechanicalAscension", "cost"): ("能量消耗", "能量点"),
        ("mechanicalAscension", "healRatio"): ("回血比例", "比例（0.2=20%）"),
        ("mechanicalAscension", "shieldGain"): ("护盾层数", "层"),
        ("mechanicalAscension", "attackMultiplier"): ("攻击倍率", "倍率"),
        ("mechanicalAscension", "moveSpeedMultiplier"): ("移速倍率", "倍率"),
        ("mechanicalAscension", "attackSpeedMultiplier"): ("攻速倍率", "倍率"),
        ("mechanicalAscension", "bulletSpeedMultiplier"): ("弹速倍率", "倍率"),
        ("mechanicalAscension", "obstacleDamageMultiplier"): ("对障碍伤害倍率", "倍率"),
        ("undyingTotem", "activeCost"): ("主动耗能", "能量点"),
        ("undyingTotem", "activeHealRatio"): ("主动回血比例", "比例（0.1=10%）"),
        ("undyingTotem", "activeShieldGain"): ("主动护盾", "层"),
        ("undyingTotem", "passiveEnergyCost"): ("被动复活耗能", "能量点"),
        ("undyingTotem", "passiveReviveHealthRatio"): ("被动复活血量比例", "比例"),
        ("undyingTotem", "passiveInvulnerable"): ("被动无敌时长", "秒"),
        ("trumpCard", "slashCost"): ("斩击耗能", "能量点"),
        ("trumpCard", "slashDamageRatio"): ("斩击伤害比例", "比例（0.1=10%）"),
        ("trumpCard", "slashLength"): ("斩击长度", "世界 px"),
        ("trumpCard", "slashHalfWidth"): ("斩击半宽", "世界 px"),
        ("trumpCard", "domainEnergyCost"): ("领域耗能", "能量点"),
        ("trumpCard", "domainDuration"): ("领域持续", "秒"),
        ("voodooBullet", "activateCost"): ("激活耗能", "能量点"),
        ("voodooBullet", "drainPerSecond"): ("持续耗能", "能量/秒"),
        ("voodooBullet", "poisonDuration"): ("毒持续", "秒"),
        ("voodooBullet", "poisonMaxStacks"): ("毒最大层数", "层"),
        ("voodooBullet", "poisonDamagePerStackPerSecond"): ("每层毒伤", "比例/秒"),
        ("paradiseMade", "cost"): ("技能耗能", "能量点"),
        ("paradiseMade", "duration"): ("持续时长", "秒"),
        ("paradiseMade", "teleportCooldown"): ("传送冷却", "秒"),
        ("paradiseMade", "safeRadiusMin"): ("安全半径下限", "世界 px"),
        ("paradiseMade", "safeRadiusMax"): ("安全半径上限", "世界 px"),
        ("bitterWinter", "cost"): ("技能耗能", "能量点"),
        ("bitterWinter", "buildDuration"): ("构筑时长", "秒"),
        ("bitterWinter", "holdDuration"): ("定身时长", "秒"),
        ("bitterWinter", "thawDuration"): ("解冻时长", "秒"),
        ("bitterWinter", "totalDuration"): ("总时长", "秒"),
        ("bitterWinter", "bossDurationScale"): ("BOSS 冻结时长倍率", "倍率"),
    }
    rows = []
    for sid, skill in field.items():
        bonus = fs_cfg["levelBonuses"].get(sid, {})
        for key, base_value in skill.items():
            if isinstance(base_value, bool) or not isinstance(base_value, (int, float)):
                continue
            if key == "drainPerSecond":
                per = -bonus.get("drainReductionPerLevel", 0)
            elif key == "teleportCooldown":
                per = -bonus.get("teleportCooldownReductionPerLevel", 0)
            else:
                per = bonus.get(key + "PerLevel", 0)
            desc, unit = param_desc.get((sid, key), (key, ""))
            levels = [fmt_num(base_value + (lv - 1) * per) for lv in range(2, 6)]
            rows.append([
                sid, skill["label"], key, desc, fmt_num(base_value), fmt_num(per),
                *levels, unit, None, None,
            ])
    add_table_sheet(
        wb, "03_改装_等级加成",
        "03 · 场地技能：基础值 / 每级增减 / Lv1–Lv5 展开（原始口径）",
        "Lv1 = 基础值；Lv2–Lv5 = 基础值 +（等级-1）× 每级增减。比例值按小数显示（0.2=20%）。耗能减免：voodoo 每秒 -0.15、paradise 传送冷却 -0.1；其余全局每级 -2 点见 02 表。",
        ["技能ID", "技能", "参数key", "参数说明", "基础值(Lv1)", "每级增减", "Lv2", "Lv3", "Lv4", "Lv5", "单位/口径", "你的定值(基础/每级)", "备注"],
        rows,
        [22, 12, 30, 24, 11, 10, 9, 9, 9, 9, 18, 24, 18],
        row_height=28,
    )

    # ---------------------------------------------------------------- 04 后勤扩容
    idle = eco["idle"]
    rows = []
    for lv in range(idle["maxUpgradeLevel"] + 1):
        cost = idle["upgradeBaseCost"] + lv * idle["upgradeCostStep"] if lv < idle["maxUpgradeLevel"] else None
        hours = idle["maxHours"] + lv * idle["upgradeHoursPerLevel"]
        parts = idle["partsPerCycle"] + lv * idle["upgradePartsPerLevel"]
        rows.append([
            lv, "已满级" if cost is None else cost, hours, parts, round(parts / hours, 3),
            None, None, None, None,
        ])
    add_table_sheet(
        wb, "04_改装_后勤扩容",
        "04 · 后勤扩容：Lv0–Lv4 现行价格与容量",
        "基础 8h / 24 零件；每级 +2h / +6 零件；Lv4 满级。升级价 1200 / 2000 / 2800 / 3600（每级 +800）。零件/小时 = 每周期零件 ÷ 挂机上限小时。",
        ["当前等级", "升到下一级价格", "挂机上限(h)", "每周期零件", "零件/小时", "你的定值_价格", "你的定值_上限h", "你的定值_零件/周期", "备注"],
        rows,
        [11, 16, 13, 13, 11, 18, 18, 20, 22],
        row_height=28,
    )

    # ---------------------------------------------------------------- 05 强化
    rows = []
    for item in shop["upgrades"]:
        max_level = item["maxLevel"]
        base = item["baseCost"]
        step = item["costStep"]
        total = max_level * base + step * max_level * (max_level - 1) // 2
        rows.append([
            item["id"], item["label"], base, step, "baseCost + level × costStep",
            max_level, base, base + 10 * step, base + (max_level - 1) * step, total,
            ", ".join(item.get("allowedModes", [])) or "全部", item["effect"], item["description"],
            None, None, None, None,
        ])
    add_table_sheet(
        wb, "05_商店_强化",
        "05 · 商店强化：现行旧价格表（Config.shop.upgrades）",
        "当前商店仍用这张旧表。价格：第 level 级（从 0 起）→ 下一级 = baseCost + level × costStep。满级总价按现公式推算，仅供看量级。",
        ["id", "名称", "baseCost", "costStep", "价格公式", "maxLevel", "0→1 价", "10→11 价", "满级前最后一价", "满级总价(推算)", "允许模式", "effect", "description", "你的定值_基础价", "你的定值_每级加价", "你的定值_上限", "备注"],
        rows,
        [10, 12, 10, 10, 25, 9, 10, 10, 14, 16, 16, 26, 60, 15, 15, 12, 20],
        row_height=48,
    )

    # ---------------------------------------------------------------- 06 增益
    rows = []
    for item in shop["boosts"]:
        modes = ", ".join(item.get("allowedModes", [])) or "全部"
        if item["id"] == "rapidBullet":
            usage = "消耗品；所有模式下一局开局消费并清零（runShop.rapidBullet）。"
        else:
            usage = "仅 endless / brave；购买的等级累计在 shopData.boosts，开局复制到 runShop 并清零。"
        rows.append([
            item["id"], item["label"], item["price"], item["maxLevel"], "固定 price / 每次购买",
            modes, item["effect"], item["description"], usage,
            None, None, None,
        ])
    add_table_sheet(
        wb, "06_商店_增益",
        "06 · 商店增益：现行旧价格表（Config.shop.boosts）",
        "这些是旧商店的“增益”页签。每个等级都按 price 收费（不是递增）；购买后累计，进入对应模式时消费。",
        ["id", "名称", "price", "maxLevel", "价格公式", "允许模式", "effect", "description", "消费 / 堆叠说明", "你的定值_价格", "你的定值_上限", "备注"],
        rows,
        [14, 12, 10, 9, 20, 16, 32, 62, 54, 15, 12, 20],
        row_height=48,
    )

    # ---------------------------------------------------------------- 07 道具
    rows = []
    for item in shop["items"]:
        modes = ", ".join(item.get("allowedModes", [])) or "全部"
        exclusive = "bomb / mortar / redBullet 三者互斥（任一 >0 时不能买另外两种）" if item["id"] in ("bomb", "mortar", "redBullet") else "无"
        rows.append([
            item["id"], item["label"], item["price"], item["maxLevel"], "固定 price / 每次购买",
            modes, item["effect"], item["description"], "消耗品；进入允许模式时开局消费并清零。",
            exclusive, None, None, None,
        ])
    add_table_sheet(
        wb, "07_商店_道具",
        "07 · 商店道具：现行旧价格表（Config.shop.items）",
        "这些是旧商店的“道具”页签。除 airSupport 外均标为消耗品；bomb / mortar / redBullet 三者互斥；airSupport 购买等级累计，冷却为 45 秒 - 1 秒/级（最低 2 秒）。",
        ["id", "名称", "price", "maxLevel", "价格公式", "允许模式", "effect", "description", "消费说明", "互斥 / 特殊", "你的定值_价格", "你的定值_上限", "备注"],
        rows,
        [12, 12, 10, 9, 20, 16, 30, 66, 38, 38, 15, 12, 20],
        row_height=48,
    )

    # ---------------------------------------------------------------- 08 皮肤
    character_by_skin = {}
    for character in rw["characters"]:
        for skin in character["skins"]:
            character_by_skin.setdefault(skin, []).append(character["label"] + "(" + character["id"] + ")")
    rows = []
    for item in shop["skins"]:
        sid = item["id"]
        bonus = rw["skinBonuses"].get(sid, {})
        rows.append([
            sid, item["label"], item["price"],
            " / ".join(character_by_skin.get(sid, [])),
            "是" if sid == "default" else "否", item["description"], item["image"],
            bonus.get("healthPct", 0), bonus.get("damagePct", 0), bonus.get("speedPct", 0),
            str(bonus.get("pending", False)).lower(), None, None,
        ])
    add_table_sheet(
        wb, "08_商店_皮肤",
        "08 · 商店皮肤：现行价格、角色映射与图片路径（Config.shop.skins）",
        "皮肤价格是旧商店的一次性解锁价；默认皮 price=0 且已解锁。角色映射来自 ReworkConfig.characters。当前皮肤数值加成全部为 0（见 09）。",
        ["id", "名称", "price", "所属角色", "默认解锁", "description", "image 路径", "healthPct", "damagePct", "speedPct", "pending", "你的定值_价格", "备注"],
        rows,
        [14, 12, 10, 26, 10, 52, 44, 10, 10, 10, 9, 15, 22],
        row_height=42,
    )

    # ---------------------------------------------------------------- 09 皮肤数值
    rows = []
    for sid, bonus in rw["skinBonuses"].items():
        label = next((x["label"] for x in shop["skins"] if x["id"] == sid), sid)
        rows.append([
            sid, label, " / ".join(character_by_skin.get(sid, [])),
            bonus.get("healthPct", 0), bonus.get("damagePct", 0), bonus.get("speedPct", 0),
            str(bonus.get("pending", False)).lower(), None, None, None, None,
        ])
    add_table_sheet(
        wb, "09_皮肤数值加成",
        "09 · 皮肤数值加成：现行全部为 0，等待 B18 定值",
        "结构已接通，但 ReworkConfig.skinBonuses 每款都是 healthPct=0 / damagePct=0 / speedPct=0 / pending=true。只允许纯数值，不加机制。",
        ["id", "名称", "所属角色", "healthPct", "damagePct", "speedPct", "pending", "你的定值_healthPct", "你的定值_damagePct", "你的定值_speedPct", "备注"],
        rows,
        [14, 12, 26, 11, 11, 11, 10, 20, 20, 20, 24],
        row_height=28,
    )

    # ---------------------------------------------------------------- 10 经济参考
    rows = []

    def add_econ(category, key, value, note, source):
        rows.append([category, key, value, note, source])

    add_econ("挂机", "maxHours", idle["maxHours"], "小时", "economy.idle.maxHours")
    add_econ("挂机", "partsPerCycle", idle["partsPerCycle"], "零件 / 满周期", "economy.idle.partsPerCycle")
    add_econ("挂机", "upgradeHoursPerLevel", idle["upgradeHoursPerLevel"], "小时 / 级", "economy.idle.upgradeHoursPerLevel")
    add_econ("挂机", "upgradePartsPerLevel", idle["upgradePartsPerLevel"], "零件 / 级", "economy.idle.upgradePartsPerLevel")
    add_econ("挂机", "maxUpgradeLevel", idle["maxUpgradeLevel"], "级", "economy.idle.maxUpgradeLevel")
    add_econ("挂机", "upgradeBaseCost", idle["upgradeBaseCost"], "零件", "economy.idle.upgradeBaseCost")
    add_econ("挂机", "upgradeCostStep", idle["upgradeCostStep"], "零件 / 级递增", "economy.idle.upgradeCostStep")
    add_econ("挂机", "claimMode", idle["claimMode"], "手动领取", "economy.idle.claimMode")
    bt = eco["battleTime"]
    add_econ("战斗时长", "timezone", bt["timezone"], "跨日口径", "economy.battleTime.timezone")
    add_econ("战斗时长", "daily.intervalMinutes", bt["daily"]["intervalMinutes"], "分钟 / 档", "economy.battleTime.daily")
    add_econ("战斗时长", "daily.partsPerInterval", bt["daily"]["partsPerInterval"], "零件 / 档", "economy.battleTime.daily")
    add_econ("战斗时长", "daily.maxMinutes", bt["daily"]["maxMinutes"], "分钟（封顶）", "economy.battleTime.daily")
    add_econ("战斗时长", "daily.maxParts", bt["daily"]["maxParts"], "零件（封顶）", "economy.battleTime.daily")
    tiers = "; ".join(f"{t['minutes']} 分钟→{t['parts']} 零件" for t in bt["lifetime"]["tiers"])
    add_econ("战斗时长", "lifetime.tiers", tiers, "累计里程碑（累加）", "economy.battleTime.lifetime.tiers")
    add_econ("战斗时长", "lifetime.recurringMinutes", bt["lifetime"]["recurringMinutes"], "分钟", "economy.battleTime.lifetime")
    add_econ("战斗时长", "lifetime.recurringParts", bt["lifetime"]["recurringParts"], "零件", "economy.battleTime.lifetime")
    add_econ("战斗时长", "countStates", ", ".join(bt["countStates"]), "只计 PLAYING", "economy.battleTime.countStates")
    add_econ("战斗时长", "countModes", ", ".join(bt["countModes"]), "不含联机", "economy.battleTime.countModes")
    add_econ("战斗时长", "claimMode", bt["claimMode"], "手动领取", "economy.battleTime.claimMode")
    for reward in eco["leaderboard"]["dailyRewards"]:
        add_econ(
            "排行榜每日奖励",
            f"rank {reward['minRank']}–{reward['maxRank']}",
            f"{reward['parts']} 零件" + (f" · {reward['label']}" if reward.get("label") else ""),
            f"effect={reward.get('effect')}",
            "economy.leaderboard.dailyRewards",
        )
    for mode, value in rw["parts"].items():
        add_econ("零件结算", mode, json.dumps(value, ensure_ascii=False), "原始对象", f"ReworkConfig.parts.{mode}")
    for contract_id, value in rw["contracts"].items():
        add_econ("契约", contract_id, json.dumps(value, ensure_ascii=False), "原始对象", f"ReworkConfig.contracts.{contract_id}")
    lb = eco["leaderboard"]
    for key in ("mode", "maxScore", "submitCooldownMs", "pollIntervalMs", "topLimit", "mockBotCount", "nicknameMaxLength"):
        add_econ("排行榜基础", key, lb[key], "原始值", f"economy.leaderboard.{key}")
    add_table_sheet(
        wb, "10_经济参考",
        "10 · 定价相关：挂机、战斗时长、每日奖励、零件结算（原版值）",
        "这些是判断商店 / 改装价格时可能需要的原版收入与产出数据；不含任何推荐。值按 JSON 原样抄录，括号内是口径说明。",
        ["分类", "参数", "当前值", "单位 / 说明", "来源字段"],
        rows,
        [16, 34, 42, 32, 44],
        row_height=30,
    )

    # ---------------------------------------------------------------- 11 环境变体占位
    rows = []
    env_labels = {e["id"]: e["label"] for e in rw["environments"]}
    for env_id, block in rw["environmentVariants"].items():
        for elite in block["eliteVariants"]:
            rows.append([
                env_id, env_labels.get(env_id, env_id), "精英", elite["id"], elite["label"],
                elite.get("status"), str(elite.get("activeSkill")), str(elite.get("affix")),
                None, None,
            ])
        boss = block["boss"]
        rows.append([
            env_id, env_labels.get(env_id, env_id), "BOSS", boss["id"], boss["label"],
            boss.get("status"), str(boss.get("activeSkill")), json.dumps(boss.get("affixes", []), ensure_ascii=False),
            None, None,
        ])
    add_table_sheet(
        wb, "11_环境变体占位",
        "11 · 环境精英 / BOSS 变体：当前全部是 placeholder（C2 未定）",
        "每环境 2 个精英 + 1 个 BOSS 都是占位：activeSkill=null、affix=null、affixes=[]。名字/专属技能/词条/数值等待用户给；通用精英/BOSS 基础盘见 12 表。",
        ["环境ID", "环境名称", "类型", "变体ID", "当前名称", "status", "activeSkill", "affix / affixes", "你的定值 / 方案", "备注"],
        rows,
        [16, 12, 9, 30, 32, 12, 14, 18, 32, 20],
        row_height=30,
    )

    # ---------------------------------------------------------------- 12 精英 BOSS 基础
    flat = []
    flatten("eliteTank", rw["eliteTank"], flat)
    flatten("bossTank", rw["bossTank"], flat)
    rows = []
    for path, value in flat:
        group = "精英基础" if path.startswith("eliteTank") else "BOSS 基础"
        rows.append([group, path, value, "原始值", None, None])
    add_table_sheet(
        wb, "12_精英BOSS基础",
        "12 · 通用精英 / BOSS 基础数值（C2 变体之前共用）",
        "原版配置 ReworkConfig.eliteTank / bossTank 的完整叶子字段。技能池、阶段阈值、弹幕、冲撞、激光、护盾、分裂弹预算等都在这里；变体专属技能/词条尚未有值。",
        ["分组", "字段路径", "当前值", "说明", "你的定值", "备注"],
        rows,
        [13, 56, 62, 12, 24, 20],
        row_height=26,
    )

    # ---------------------------------------------------------------- 13 原版贴图规格
    rows = compute_original_art_stats()
    add_table_sheet(
        wb, "13_原版贴图规格",
        "13 · 原版坦克贴图（assets/images/tanks/ 现役）量化数据",
        "原版是 512² RGBA、带抗锯齿/照片质感的现役贴图；P2 enemy/elite/boss 候选未接线，不在本表。颜色数/alpha 级数/半透明占比是按像素统计，bbox 为可见像素包围盒 [x0,y0,x1,y1)。",
        ["坦克", "角色", "层级", "文件", "画布", "bbox(画布)", "内容尺寸", "颜色数", "alpha 级数", "半透明像素占比%", "运行时scale", "muzzleDistance", "pixelated"],
        rows,
        [11, 11, 8, 46, 12, 22, 13, 11, 11, 16, 12, 14, 11],
        row_height=28,
    )

    # ---------------------------------------------------------------- 14 来源索引
    sources = [
        ["js/config.js", "Config.shop", "旧商店全量：categories / upgrades / boosts / items / skins"],
        ["js/config.js", "Config.shop.upgrades", "05 表：强化 3 项"],
        ["js/config.js", "Config.shop.boosts", "06 表：增益 5 项"],
        ["js/config.js", "Config.shop.items", "07 表：道具 5 项"],
        ["js/config.js", "Config.shop.skins", "08 表：皮肤 8 项 / 图片路径"],
        ["js/rework-config.js", "ReworkConfig.fieldSkills", "02–03 表：场地技能基础值与效果"],
        ["js/rework-config.js", "ReworkConfig.economy.refit.fieldSkill", "02–03 表：解锁/升级价、maxLevel、每级加成"],
        ["js/rework-config.js", "ReworkConfig.economy.idle", "04 / 10 表：挂机容量与升级"],
        ["js/rework-config.js", "ReworkConfig.economy.battleTime", "10 表：每日 / 累计战斗时长奖励"],
        ["js/rework-config.js", "ReworkConfig.economy.leaderboard.dailyRewards", "10 表：排行榜每日奖励"],
        ["js/rework-config.js", "ReworkConfig.characters / skinBonuses", "08–09 表：皮肤角色映射与当前全 0 数值"],
        ["js/rework-config.js", "ReworkConfig.environmentVariants", "11 表：6 环境变体占位"],
        ["js/rework-config.js", "ReworkConfig.eliteTank / bossTank", "12 表：通用精英 / BOSS 基础数值"],
        ["js/shop.js", "getShopCost / purchaseShopItem / activateRunShop", "05–07 表价格与消费语义"],
        ["js/rework-economy.js", "getRefitItems / getIdleCapacity / getIdleUpgradeCost / getFieldSkillUpgradeCost", "02–04 表改装价格与容量公式"],
        ["assets/images/tanks/", "player/enemy/elite/boss-{hull,turret}.png", "13 表：现役原版贴图统计"],
        ["docs/原版数值原始数据.json", "shop + rework", "本表数据的完整原始 JSON 导出"],
    ]
    add_table_sheet(
        wb, "14_来源索引",
        "14 · 数据来源索引（可回查原始字段）",
        "所有原值均来自 commit 3627ada 的现行源码；原始 JSON 与源码字段一一对应。修改游戏请改源码配置，不要只改本表。",
        ["文件", "字段 / 函数", "用途 / 对应工作表"],
        sources,
        [34, 62, 70],
        row_height=28,
    )

    wb.save(OUT_PATH)
    print("wrote", OUT_PATH)
    print("sheets:", ", ".join(ws.title for ws in wb.worksheets))


if __name__ == "__main__":
    main()
