"""Export the gacha calendar and prize odds from the English Android 2.6.2 tables."""
import argparse
import hashlib
import itertools
import json
import math
from collections import Counter, defaultdict
from fractions import Fraction
from functools import lru_cache
from pathlib import Path


TABLES = {
    "jobs": "GachaJob", "equipment": "GachaEquip", "facilities": "GachaChip",
    "items": "GachaItem", "friends": "GachaFriend",
}
RANK = {2: "D", 3: "C", 4: "B", 5: "A", 6: "S"}


def rows(directory, table):
    for line in (directory / f"{table}.txt").read_text(encoding="utf-8-sig").splitlines():
        fields = line.split("\t")
        if fields[0].isdigit():
            yield fields


def pairs(text):
    if text == "n/a":
        return ()
    return tuple(tuple(map(int, pair.split(","))) for pair in text.split("<br>"))


def job_pairs(row, cursor):
    assert row[cursor] == "1"
    count = int(row[cursor + 1])
    cursor += 2
    result = []
    for _ in range(count):
        size, group, weight = map(int, row[cursor:cursor + 3])
        assert size == 2
        result.append((group, weight))
        cursor += 3
    return tuple(result), cursor


def config(kind, row):
    if kind == "jobs":
        normal, cursor = job_pairs(row, 8)
        special, cursor = job_pairs(row, cursor)
        assert row[cursor] == "4" and row[cursor + 5] == "5"
        rates = row[cursor + 1:cursor + 5]
        occurrences = row[cursor + 6:]
        name = row[6] if row[6] != "Not used" else row[5]
    else:
        assert row[7] == "4"
        normal = pairs(row[6])
        rates = row[8:12]
        name = row[5]
        if kind == "facilities":
            special = pairs(row[20])
            assert row[12] == "5"
            occurrences = row[13:18]
            name = row[19] if row[19] != "未使用" else row[18]
        else:
            special = pairs(row[12])
            occurrences = row[14:]
    start_month, start_day, end_month, end_day = map(int, row[1:5])
    return dict(id=int(row[0]), kind=kind, source=TABLES[kind], title=name,
                start=[start_month, start_day], end=[end_month, end_day],
                groups=normal, extraS=special, rankChecks=tuple(map(int, rates)),
                occurrences=tuple(map(int, occurrences)))


def rewards(directory):
    catalog = {}
    for kind, table, group, rank, name, quantity in (
        ("jobs", "Job", 4, None, 1, None),
        ("equipment", "Equip", 5, 6, 1, None),
        ("facilities", "MapChip", 5, 6, 8, 7),
        ("items", "Item", 5, 7, 1, None),
    ):
        buckets = defaultdict(list)
        for row in rows(directory, table):
            rank_column = rank
            if kind == "jobs":
                # The jagged sale-condition field starts at column 8.
                rank_column = 9
                for _ in range(int(row[8])):
                    rank_column += 1 + int(row[rank_column])
            buckets[int(row[group]), int(row[rank_column])].append(
                dict(id=int(row[0]), name=row[name], quantity=int(row[quantity]) if quantity else 1))
        catalog[kind] = buckets
    return catalog


def facility_artwork(directory, public, banners):
    icons = public / "website_icons"

    def entries(manifest, key):
        return json.loads((icons / manifest).read_text(encoding="utf-8-sig"))[key]

    furniture = {icon["id"]: icon["filename"] for icon in entries("manifest.json", "furniture")}
    assembled = {icon["id"]: icon["filename"]
                 for icon in entries("facilities_assembled/manifest.json", "icons")}
    confirmed = {icon["id"]: icon["filename"]
                 for icon in entries("facilities_confirmed/manifest.json", "icons")
                 if icon.get("type") == "facility"}
    chips = {int(row[0]): row for row in rows(directory, "MapChip")}
    prize_ids = {prize["id"] for banner in banners for prize in banner["prizes"]}
    artwork = {}
    for chip_id in sorted(prize_ids):
        related_type, facility_id = map(int, chips[chip_id][15:17])
        if chip_id in furniture:
            path = f"website_icons/furniture/{furniture[chip_id]}"
        elif related_type != 1:
            raise ValueError(f"No facility or furniture binding for MapChip {chip_id}")
        elif facility_id == 28:
            path = "world-assets/builder/entrance-28-0.png"
        elif chips[chip_id][8] == "Reclaimed Land":
            path = "world-assets/builder/menu-reclaim.png"
        elif facility_id in assembled:
            path = f"website_icons/facilities_assembled/{assembled[facility_id]}"
        elif facility_id in confirmed:
            path = f"website_icons/facilities_confirmed/{confirmed[facility_id]}"
        else:
            path = f"world-assets/builder/menu-{facility_id}.png"
        if not (public / path).is_file():
            raise FileNotFoundError(f"Missing art for MapChip {chip_id}: {path}")
        artwork[chip_id] = path
    return artwork


def swap_position(position, tail, selected):
    if position == tail:
        return selected
    return tail if position == selected else position


@lru_cache(maxsize=None)
def first_pair_order(size):
    # Reverse the actual swaps (n-1 down to 2) to track the two surviving slots.
    ordered = {(0, 1): Fraction(1)}
    for tail in range(2, size):
        updated = defaultdict(Fraction)
        for (first, second), chance in ordered.items():
            for selected in range(tail + 1):
                before = (swap_position(first, tail, selected),
                          swap_position(second, tail, selected))
                updated[before] += chance / (tail + 1)
        ordered = updated
    return ordered


@lru_cache(maxsize=None)
def group_distribution(groups):
    checks = [Fraction(weight, 1000) for _, weight in groups]
    failure = math.prod(1 - chance for chance in checks)
    if len(groups) < 2:
        return dict(zip((group for group, _ in groups), checks)), failure

    ordered = first_pair_order(len(groups))
    result = defaultdict(Fraction)
    for index, (group, _) in enumerate(groups):
        other_success_counts = [Fraction(1)]
        for other, hit in enumerate(checks):
            if other == index:
                continue
            following = [Fraction(0)] * (len(other_success_counts) + 1)
            for count, chance in enumerate(other_success_counts):
                following[count] += chance * (1 - hit)
                following[count + 1] += chance * hit
            other_success_counts = following
        # With one more shuffle swap, each successful group is equally likely
        # to be first. The missing swap matters only when both front groups hit.
        uniform_order = sum(chance / (count + 1) for count, chance in enumerate(other_success_counts))
        front_bias = sum(checks[other] * (ordered.get((index, other), 0) -
                        ordered.get((other, index), 0)) / 2
                         for other in range(len(groups)) if other != index)
        result[group] += checks[index] * (uniform_order + front_bias)
    assert sum(result.values()) + failure == 1
    return dict(result), failure


def rank_distribution(checks, fallback):
    remaining = Fraction(1)
    result = defaultdict(Fraction)
    for rank, weight in enumerate(checks, 3):
        chance = Fraction(weight, 1000)
        result[rank] += remaining * chance
        remaining *= 1 - chance
    result[fallback] += remaining
    return result


@lru_cache(maxsize=None)
def modeled_pool(kind, groups, extra_s, rank_checks, friend):
    regular, failure = group_distribution(groups)
    special, _ = group_distribution(extra_s if not friend else ())
    ordinary_ranks = rank_distribution(rank_checks, 3 if kind == "jobs" else 2)
    scheduled = defaultdict(Fraction)
    for group, chance in regular.items():
        for rank, rank_chance in ordinary_ranks.items():
            scheduled[group, rank] += chance * rank_chance
    for group, chance in special.items():
        scheduled[group, 6] += failure * chance
    return dict(scheduled)


def pool(config_row, catalog, friend_checks=None):
    kind = config_row["kind"]
    masses = modeled_pool(kind, config_row["groups"], config_row["extraS"],
                          friend_checks or config_row["rankChecks"], friend_checks is not None)
    total = sum(chance for key, chance in masses.items() if catalog[kind].get(key))
    assert total > 0, (kind, config_row["id"])
    result = []
    for (group, rank), chance in masses.items():
        entries = catalog[kind].get((group, rank), ())
        if entries and chance:
            each = chance / total / len(entries)
            result.extend(dict(entry, rank=RANK[rank], group=group, probability=float(each))
                          for entry in entries)
    assert math.isclose(sum(row["probability"] for row in result), 1.0, abs_tol=1e-12)
    assert len({row["id"] for row in result}) == len(result)
    return sorted(result, key=lambda row: (-"DCBAS".index(row["rank"]), -row["probability"], row["name"]))


def ranks(prizes):
    result = Counter()
    for prize in prizes:
        result[prize["rank"]] += prize["probability"]
    return dict(result)


def verify_shuffle():
    # Check every permitted shuffle path for a small input independently.
    for size in range(1, 7):
        groups = tuple((index, (index + 1) * 13) for index in range(size))
        analytical, _ = group_distribution(groups)
        brute = defaultdict(Fraction)
        shuffle_paths = 0
        for indices in itertools.product(*(range(tail + 1) for tail in range(size - 1, 1, -1))):
            indices_by_position = list(range(size))
            for tail, selected in zip(range(size - 1, 1, -1), indices):
                indices_by_position[tail], indices_by_position[selected] = indices_by_position[selected], indices_by_position[tail]
            remaining = Fraction(1)
            for index in indices_by_position:
                hit = Fraction(groups[index][1], 1000)
                brute[index] += remaining * hit
                remaining *= 1 - hit
            shuffle_paths += 1
        assert {index: chance / shuffle_paths for index, chance in brute.items()} == analytical


def compact_pool(prizes, profiles, profile_indices, prize_index):
    profile_key = tuple((prize["id"], prize["probability"]) for prize in prizes)
    if profile_key in profile_indices:
        return profile_indices[profile_key]
    profile_index = len(profiles)
    profile_indices[profile_key] = profile_index
    for prize in prizes:
        identity = {key: prize[key] for key in ("id", "name", "rank", "quantity")}
        assert prize_index.setdefault(prize["id"], identity) == identity
    profiles.append(dict(ranks=ranks(prizes), odds=profile_key))
    return profile_index


def export(directory, app):
    verify_shuffle()
    catalog = rewards(directory)
    banners = {kind: [config(kind, row) for row in rows(directory, table)]
               for kind, table in TABLES.items() if kind != "friends"}
    friend = config("friends", next(rows(directory, TABLES["friends"])))
    # The published job reminder numbering skipped row 6 (Merchant) and
    # inserted row 58 (Santa Claus) before row 55 (Knight).
    legacy_job_rows = (*range(1, 6), *range(7, 55), 58, 55)
    job_ids = {row_id: f"job-{index:02}" for index, row_id in enumerate(legacy_job_rows, 1)}
    rotation = {}
    prize_data = {}
    facility_banners = []
    for kind, entries in banners.items():
        assert [row["id"] for row in entries] == list(range(len(entries)))
        profiles, profile_indices, prize_index, pools_by_banner = [], {}, {}, []
        rotation[kind] = []
        for banner in entries:
            prizes = pool(banner, catalog)
            friend_prizes = pool(banner, catalog, friend["rankChecks"])
            pools_by_banner.append([
                compact_pool(prizes, profiles, profile_indices, prize_index),
                compact_pool(friend_prizes, profiles, profile_indices, prize_index),
            ])
            banner_id = banner["id"]
            if not banner_id:
                continue
            start_month, start_day = banner["start"]
            end_month, end_day = banner["end"]
            assert start_month == end_month
            featured = [prize for prize in sorted(prizes, key=lambda prize: prize["id"])
                        if prize["rank"] == "S" or kind == "equipment" and prize["group"] == 11]
            featured_names = [prize["name"].removeprefix("S/ ") for prize in featured]
            if kind == "jobs":
                if len(banner["extraS"]) == 1:
                    reminder_id = job_ids.get(banner_id, f"job-native-{banner_id:02}")
                    title = banner["title"].replace("S Rank ", "S-rank ").replace("S Grade ", "S-rank ")
                else:
                    reminder_id = f"job-wide-{start_month:02}-{start_day:02}"
                    title = "S-rank Job Pool"
                label = "S Rank Job Event"
            elif kind == "facilities":
                reminder_id = f"fac-{start_month:02}"
                title, label = "S-rank Facility Event", "Featured S facilities"
                facility_banners.append(dict(prizes=prizes))
            elif banner["extraS"]:
                reminder_id = f"sweapon-{banner_id - 24:02}"
                title = ("S-rank " + " & ".join(featured_names) if len(featured_names) <= 2
                         else f"S-rank {featured_names[0]} +{len(featured_names) - 1} more")
                label = "One-day S weapon pool"
            else:
                reminder_id = f"kairo-{banner_id:02}"
                title, label = "Kairo Series", "Recurring weapon event"
            rotation[kind].append(dict(
                id=banner_id, reminderId=reminder_id, title=title, poolLabel=label,
                month=start_month, startDay=start_day, endDay=end_day,
                featured=[prize["id"] for prize in featured],
                sRate=ranks(prizes).get("S", 0),
            ))
        prize_data[kind] = dict(prizes=prize_index, profiles=profiles, banners=pools_by_banner)
    facility_banners.append(dict(prizes=pool(banners["facilities"][0], catalog)))
    artwork = facility_artwork(directory, app / "public", facility_banners)
    for prize_id, path in artwork.items():
        prize_data["facilities"]["prizes"][prize_id]["artwork"] = "/" + path
    source = {
        table: hashlib.sha256((directory / f"{table}.txt").read_bytes()).hexdigest()
        for table in (*TABLES.values(), "Job", "Equip", "MapChip", "Item")
    }
    game_data = app / "src/game-data"
    for filename, value in (
        ("native-gacha-rotation.json", dict(version="2.6.2", tables=source, rotation=rotation)),
        ("native-gacha-prizes.json", prize_data),
    ):
        (game_data / filename).write_text(
            json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    for kind, entries in rotation.items():
        print(f"{kind}: {len(entries)} windows, {len(prize_data[kind]['profiles'])} unique prize profiles")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tables", type=Path, help="Original English.lproj table folder")
    parser.add_argument("--app", type=Path,
                        default=Path(__file__).resolve().parents[2] / "artifacts/kingdom-adventures")
    arguments = parser.parse_args()
    export(arguments.tables, arguments.app)
