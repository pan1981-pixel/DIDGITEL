#!/usr/bin/env python3
"""Збирає дані з Excel-файлів репозиторію у docs/data.js для дашборду.

Запуск з кореня репозиторію:  python3 scripts/build_data.py
Потрібні: pandas, openpyxl.

Суми наводяться з ПДВ. Де в джерелі сума без ПДВ, її переведено за ставкою 20%
(так само, як в аналізі ринку ДПНП/ПНСП).
"""
from __future__ import annotations

import json
import math
import re
import warnings
from collections import Counter, defaultdict
from datetime import date, datetime
from pathlib import Path

import openpyxl
import pandas as pd

warnings.filterwarnings("ignore")
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "data.js"

F_MARKET = ROOT / "market-analysis-report-07.12.2026.xlsx"
F_RATIONS = ROOT / "Аналіз_ринку_ДПНП_ПНСП_2026_ПК (1) (3).xlsx"
F_NGU = ROOT / "Пайки НГУ 2025-2026 і прогноз 2027 (повна).xlsx"
F_AOZ27 = ROOT / "АОЗ Каталог 2027 тушонка.xlsx"
F_DEPT = ROOT / "Звіт тендерний відділ (1).xlsx"

DIGITEL_EDRPOU = "32701799"
VAT = 1.2


# ---------------------------------------------------------------- helpers
def num(v):
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return None if (isinstance(v, float) and math.isnan(v)) else float(v)
    s = str(v).replace("\xa0", " ").replace(" ", "").replace(",", ".")
    s = re.sub(r"[^0-9.\-]", "", s)
    try:
        return float(s) if s not in ("", ".", "-") else None
    except ValueError:
        return None


def d(v):
    """Дата у форматі YYYY-MM-DD або None."""
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return None
    if isinstance(v, (datetime, date, pd.Timestamp)):
        if pd.isna(v):
            return None
        return v.strftime("%Y-%m-%d")
    s = str(v).strip()
    m = re.match(r"(\d{4}-\d{2}-\d{2})", s)
    return m.group(1) if m else None


def txt(v):
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return None
    s = re.sub(r"\s+", " ", str(v)).strip()
    return s or None


def edr(v):
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return None
    s = str(v).strip()
    if s.endswith(".0"):
        s = s[:-2]
    s = re.sub(r"\D", "", s)
    if not s:
        return None
    return s.zfill(8) if len(s) < 8 else s


def r2(x):
    return None if x is None else round(x, 2)


ORG_FORMS = [
    (r"ТОВАРИСТВО З ОБМЕЖЕНОЮ ВІДПОВІДАЛЬНІСТЮ", "ТОВ"),
    (r"ПРИВАТНЕ ПІДПРИЄМСТВО", "ПП"),
    (r"ФІЗИЧНА ОСОБА[ -]ПІДПРИЄМЕЦЬ", "ФОП"),
    (r"ДЕРЖАВНЕ ПІДПРИЄМСТВО", "ДП"),
    (r"АКЦІОНЕРНЕ ТОВАРИСТВО", "АТ"),
    (r"ПРИВАТНЕ АКЦІОНЕРНЕ ТОВАРИСТВО", "ПрАТ"),
]


def norm_org(name):
    s = txt(name)
    if not s:
        return None
    for pat, rep in ORG_FORMS:
        s = re.sub(pat, rep, s, flags=re.I)
    s = s.replace("«", '"').replace("»", '"').replace("“", '"').replace("”", '"')
    s = re.sub(r'"{2,}', '"', s)
    s = re.sub(r"\s+", " ", s).strip(' ,')
    return s


CATS = [
    ("Комплекти за Каталогом АОЗ", r"за каталогом|каталогу продуктів|комплект продуктів харчування"),
    ("Пайки ДПНП/ПНСП", r"пайк|дпнп|пнсп|польов|раціон|сухпай|сухий пай|норм[аи] ?№"),
    ("Продуктові набори", r"набор|набір|комплект продукт|продуктов[іий] набор"),
    ("Мед і джеми", r"\bмед\b|меду\b|джем|повидл|конфітюр"),
    ("Консерви / тушонка", r"консерв|тушкован|тушонк|тушенк"),
    ("Каші та готові страви", r"\bкаш|готов[іа] страв|готових страв|страв[аи]"),
    ("Дріжджі", r"дріждж"),
]


def category(*texts):
    s = " ".join(t for t in texts if t).lower()
    for name, pat in CATS:
        if re.search(pat, s):
            return name
    return "Інші продукти"


class Dict:
    """Словник рядків → індекс (щоб JSON був компактним)."""

    def __init__(self):
        self.items: list = []
        self.idx: dict = {}

    def __call__(self, v):
        if v is None:
            return -1
        if v not in self.idx:
            self.idx[v] = len(self.items)
            self.items.append(v)
        return self.idx[v]


# ---------------------------------------------------------------- market
def build_market():
    wb = openpyxl.load_workbook(F_MARKET, read_only=True)
    ids, urls = [], []
    for (cell,) in wb.active.iter_rows(min_row=2, min_col=2, max_col=2, values_only=True):
        m = re.search(r'HYPERLINK\("([^"]+)",\s*"([^"]+)"\)', str(cell))
        ids.append(m.group(2) if m else None)
        urls.append(m.group(1) if m else None)
    df = pd.read_excel(F_MARKET)
    df["id"] = ids
    url_of = dict(zip(ids, urls))
    df = df[df["id"].notna()].copy()

    D = {k: Dict() for k in ("customer", "region", "type", "status", "cpv", "cat", "unit", "org")}
    org_names: dict[str, Counter] = defaultdict(Counter)

    tenders, bids = [], []
    seen_bid = set()
    WIN = {"визнаний переможцем": 1, "договір підписаний": 2}
    BST = {"дискваліфіковано": 3, "не розглядався": 4}

    for tid, g in df.groupby("id", sort=False):
        r0 = g.iloc[0]
        k = VAT if txt(r0["з ПДВ"]) == "Ні" else 1.0
        item = txt(str(r0["Назва позиції"]).split("\n")[0])
        lot = txt(r0["Назва лоту"])
        lot = None if lot == "Немає лотів" else lot
        cat = category(str(r0["Назва позиції"]), lot, txt(r0["Назва CPV-коду"]))
        # кількість: унікальні (лот, позиція)
        qty_rows = g.drop_duplicates(subset=["Назва лоту", "Назва позиції"])
        units = set(qty_rows["Одиниця виміру"].dropna().astype(str))
        qty = sum(num(x) or 0 for x in qty_rows["Кількість одиниць"])
        unit = units.pop() if len(units) == 1 else "різні"
        # бюджет: сума бюджетів лотів, якщо є, інакше бюджет закупівлі
        lb = g.drop_duplicates(subset=["Назва лоту"])["Бюджет лоту"]
        lb_vals = [num(x) for x in lb if str(x) != "Немає лотів"]
        budget = num(r0["Бюджет закупівлі"])
        if lb_vals and all(v is not None for v in lb_vals) and sum(lb_vals) > 0:
            budget = sum(lb_vals)
        budget = budget * k if budget is not None else None

        parts, win_sum, winners = set(), 0.0, Counter()
        c_start = c_end = None
        for _, r in g.iterrows():
            name = norm_org(r["Учасник"])
            if not name:
                continue
            e = edr(r["Учасник ЄДРПОУ"]) or name
            org_names[e][name] += 1
            final = num(r["Кінцева пропозиція"])
            key = (tid, txt(r["Назва лоту"]), e, final)
            if key in seen_bid:
                continue
            seen_bid.add(key)
            st = txt(r["Статус пропозиції"]) or ""
            code = WIN.get(st, BST.get(st, 5))
            bid = final * k if final is not None else None
            parts.add(e)
            init = num(r["Початкова пропозиція"])
            drop = num(r["% падіння на аукціоні"])
            bids.append([len(tenders), e, r2(bid), code, r2(init * k) if init else None, drop])
            if code in (1, 2):
                win_sum += bid or 0
                winners[e] += bid or 0
                cs, ce = d(r["Дата початку дії договору:"]), d(r["Дата закінчення договору:"])
                c_start = c_start or cs
                c_end = max(filter(None, [c_end, ce]), default=None)
        top_winner = winners.most_common(1)[0][0] if winners else None
        tenders.append({
            "id": tid,
            "d": d(r0["Дата відкриття закупівлі"]),
            "c": D["customer"](txt(r0["Замовник"])),
            "ce": edr(r0["ЄДРПОУ замовника"]),
            "r": D["region"](txt(r0["Регіон замовника"]) or "Не вказано"),
            "t": D["type"](txt(r0["Тип закупівлі"])),
            "s": D["status"](txt(r0["Статус"]).replace("завершений", "завершено").replace("скасований", "скасована")),
            "cpv": D["cpv"](txt(r0["Назва CPV-коду"]).split(";")[0]),
            "k": D["cat"](cat),
            "i": item[:90] if item else None,
            "q": r2(qty),
            "u": D["unit"](unit),
            "b": r2(budget),
            "n": len(parts),
            "w": top_winner,
            "ws": r2(win_sum) if winners else None,
            "cs": c_start,
            "cend": c_end,
            "vat": 0 if k > 1 else 1,
        })

    # учасники → індекси
    orgs = {e: c.most_common(1)[0][0] for e, c in org_names.items()}
    org_list = sorted(orgs)
    oidx = {e: i for i, e in enumerate(org_list)}
    for t in tenders:
        t["w"] = oidx.get(t["w"], -1) if t["w"] else -1
    for b in bids:
        b[1] = oidx[b[1]]
    cols = ["id", "d", "c", "ce", "r", "t", "s", "cpv", "k", "i", "q", "u", "b", "n", "w", "ws", "cs", "cend", "vat"]
    return {
        "cols": cols,
        "rows": [[t[c] for c in cols] for t in tenders],
        "bids": bids,  # [tenderIdx, orgIdx, bidWithVAT, code(1 переможець,2 договір,3 дискв,4 не розгл,5 інше), initial, dropPct]
        "orgs": [[orgs[e], e if e.isdigit() else ""] for e in org_list],
        "dict": {k: v.items for k, v in D.items() if k != "org"},
    }


# ---------------------------------------------------------------- rations contracts
def build_rations():
    c = pd.read_excel(F_RATIONS, sheet_name="Договори", header=3)
    c = c[c["ID закупівлі"].astype(str).str.startswith("UA-")]
    contracts = []
    for _, r in c.iterrows():
        contracts.append({
            "id": r["ID закупівлі"],
            "cust": txt(r["Замовник"]),
            "grp": txt(r["Група замовників"]),
            "prod": txt(r["Продукт"]),
            "lot": txt(r["Лот"]),
            "sup": norm_org(r["Переможець (постачальник)"]),
            "e": edr(r["ЄДРПОУ"]),
            "sum": r2(num(r["Сума договору, грн з ПДВ"])),
            "sign": d(r["Дата підписання"]),
            "qty": num(r["Кількість, од. (пайків)"]),
            "price": r2(num(r["Ціна за од., грн з ПДВ"])),
            "till": d(r["Поставка до"]),
            "year": txt(r["Рік поставки"]),
            "st": txt(r["Статус договору"]),
        })

    reg = pd.read_excel(F_RATIONS, sheet_name="Реєстр_2026", header=3)
    reg = reg[reg["ID закупівлі"].astype(str).str.startswith("UA-")]
    registry = []
    for _, r in reg.iterrows():
        registry.append({
            "id": r["ID закупівлі"],
            "d": d(r["Дата оголошення"]),
            "cust": txt(r["Замовник"]),
            "grp": txt(r["Група замовників"]),
            "prod": txt(r["Продукт"]),
            "subj": txt(r["Предмет (коротко)"]),
            "proc": txt(r["Вид процедури"]),
            "exp": r2(num(r["Очікувана вартість з ПДВ, грн"])),
            "st": txt(r["Статус"]),
            "lots": num(r["Лотів"]),
            "lotsFail": num(r["Лотів не відбулось"]),
            "signed": r2(num(r["Укладено договорів, грн з ПДВ"])),
            "nc": num(r["К-сть договорів"]),
        })

    s = pd.read_excel(F_RATIONS, sheet_name="Ставки", header=3)
    s = s[s["Учасник"].notna()]
    bids = []
    for _, r in s.iterrows():
        bids.append({
            "lot": int(num(r["Лот (№ рядка у файлі)"]) or 0),
            "d": d(r["Кінцева дата подання"]),
            "cust": txt(r["Замовник"]),
            "subj": txt(r["Предмет / лот"]),
            "qty": num(r["К-сть, од."]),
            "who": txt(r["Учасник"]),
            "bid": r2(num(r["Ставка з ПДВ, грн"])),
            "unit": r2(num(r["Ціна за од., грн з ПДВ"])),
            "res": txt(r["Результат ДІДЖИТЕЛ у лоті"]),
            "dig": r2(num(r["Ставка ДІДЖИТЕЛ у лоті, грн з ПДВ"])),
            "diff": num(r["Різниця до ДІДЖИТЕЛ"]),
        })
    return {"contracts": contracts, "registry": registry, "bids": bids}


# ---------------------------------------------------------------- NGU
def build_ngu():
    g = pd.read_excel(F_NGU, sheet_name="НГУ_лоти")
    g = g[g["ID закупівлі (посилання)"].astype(str).str.startswith("UA-")]
    lots = []
    for _, r in g.iterrows():
        lots.append({
            "id": r["ID закупівлі (посилання)"],
            "lot": num(r["Лот"]),
            "cust": txt(r["Замовник"]),
            "proc": txt(r["Спосіб закупівлі"]),
            "end": d(r["Кінець подання"]),
            "kind": txt(r["Вид пайка"]),
            "strong": txt(r["Посилений"]),
            "qty": num(r["Кількість, наборів"]),
            "norms": r2(num(r["Добових норм"])),
            "exp": r2(num(r["Очікувана вартість, грн з ПДВ"])),
            "offers": num(r["Пропозицій"]),
            "st": txt(r["Статус лоту"]),
            "win": norm_org(r["Переможець"]),
            "price": r2(num(r["Ціна за набір, грн з ПДВ"])),
            "disc": num(r["Знижка від очікуваної"]),
            "sum": r2(num(r["Сума договору, грн з ПДВ"])),
            "till": d(r["Строк поставки за тендером (до)"]),
            "cTill": d(r["Договір діє до"]),
            "cState": txt(r["Стан договору (Prozorro)"]),
            "paid": r2(num(r["Оплачено за звітом, грн"])),
            "per": txt(r["Період"]),
            "q": (txt(r["Квартал"]) or "") + " " + str(int(num(r["Рік"]) or 0)),
        })
    p = pd.read_excel(F_NGU, sheet_name="Прогноз_2027", header=None)
    forecast = []
    for i in range(22, 25):
        forecast.append({"sc": txt(p.iat[i, 0]), "norms": r2(num(p.iat[i, 1])),
                         "price": r2(num(p.iat[i, 2])), "sum": r2(num(p.iat[i, 3])), "logic": txt(p.iat[i, 4])})
    season = []
    for i in range(27, 31):
        season.append({"q": txt(p.iat[i, 0]), "share": num(p.iat[i, 1]), "sum": r2(num(p.iat[i, 2]))})
    return {"lots": lots, "forecast": forecast, "season": season}


# ---------------------------------------------------------------- AOZ catalog 2027
def build_aoz():
    raw = pd.read_excel(F_AOZ27, sheet_name="Лоти_АОЗ_2027", header=None)
    hdr = raw.index[raw[0].astype(str).str.startswith("Закупівля")][0]
    a = pd.read_excel(F_AOZ27, sheet_name="Лоти_АОЗ_2027", header=hdr)
    a = a[a.iloc[:, 0].astype(str).str.startswith("UA-")]
    lots = []
    for _, r in a.iterrows():
        v = list(r.values)
        lots.append({
            "id": v[0], "lot": num(v[1]), "region": txt(v[2]),
            "zsu": num(v[3]), "dsst": num(v[4]), "pets": num(v[5]), "pd": num(v[6]),
            "exp": r2(num(v[7])), "offers": num(v[8]), "win": norm_org(v[9]), "we": edr(v[10]),
            "offer": r2(num(v[11])), "sum": r2(num(v[12])), "price": r2(num(v[13])), "disc": num(v[14]),
        })
    raw = pd.read_excel(F_AOZ27, sheet_name="Учасники", header=None)
    hdr = raw.index[raw[0].astype(str) == "Закупівля"][0]
    u = pd.read_excel(F_AOZ27, sheet_name="Учасники", header=hdr)
    u = u[u["Закупівля"].astype(str).str.startswith("UA-")]
    bids = []
    for _, r in u.iterrows():
        bids.append({"id": r["Закупівля"], "lot": num(r["Лот"]), "who": norm_org(r["Учасник"]),
                     "e": edr(r["ЄДРПОУ"]), "bid": r2(num(r["Пропозиція, грн"])),
                     "price": r2(num(r["Ціна комплекту, грн"])), "place": num(r["Місце за ціною"]),
                     "win": txt(r["Переможець?"]) == "так"})
    return {"lots": lots, "bids": bids}


# ---------------------------------------------------------------- tender department
RES_MAP = {
    "ПОБЕДА": "Перемога",
    "ЗАНЯЛИ 2-е место и ниже": "2-ге місце і нижче",
    "Не соответствуем квалификации": "Невідповідність кваліфікації",
    "Не проходим по бюджету": "Не проходимо за бюджетом",
    "АНАЛИЗ РЫНКА": "Аналіз ринку",
}


def build_dept():
    out, seen = [], set()
    for sh in ("Звіт тендерного відділу 2026", "Звіт тендерного відділу"):
        z = pd.read_excel(F_DEPT, sheet_name=sh)
        for _, r in z.iterrows():
            if pd.isna(r["Подача пропозицій"]):
                continue
            key = (txt(r["Ідентифікатор закупівлі:"]), d(r["Подача пропозицій"]), txt(r["Назва"]), txt(r["Кількість одиниць"]))
            if key in seen:
                continue
            seen.add(key)
            res = txt(r["Признак по результату"])
            out.append({
                "url": txt(r["Ідентифікатор закупівлі:"]),
                "d": d(r["Подача пропозицій"]),
                "cust": txt(r["Найменування закупівельника:"]),
                "name": txt(r["Назва"]),
                "exp": txt(r["Очікувана вартість:"]),
                "qty": num(r["Кількість одиниць"]),
                "part": txt(r["Рішення - УЧАСТЬ"]),
                "res": RES_MAP.get(res, res),
                "note": (txt(r["Примітки:"]) or "")[:400],
            })
    out.sort(key=lambda x: x["d"] or "", reverse=True)
    return out


def main():
    data = {
        "generated": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "digitel": DIGITEL_EDRPOU,
        "market": build_market(),
        "rations": build_rations(),
        "ngu": build_ngu(),
        "aoz": build_aoz(),
        "dept": build_dept(),
    }
    js = "window.DATA = " + json.dumps(data, ensure_ascii=False, separators=(",", ":"), default=str) + ";\n"
    OUT.write_text(js, encoding="utf-8")
    m = data["market"]
    print(f"OK → {OUT.relative_to(ROOT)}  {len(js)/1e6:.2f} MB")
    print(f"  ринок: {len(m['rows'])} закупівель, {len(m['bids'])} пропозицій, {len(m['orgs'])} учасників")
    print(f"  пайки: {len(data['rations']['contracts'])} договорів, {len(data['rations']['bids'])} ставок")
    print(f"  НГУ: {len(data['ngu']['lots'])} лотів;  АОЗ-2027: {len(data['aoz']['lots'])} лотів")
    print(f"  тендерний відділ: {len(data['dept'])} записів")


if __name__ == "__main__":
    main()
