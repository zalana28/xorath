"""Upper bounds for deterministic, fixed interventions on price receipts.

Each bucket gets hindsight access to its most frequent correct answer. The
answer is a mask or abstain, before the separate publication guard. Ties and
impossible quotes both count as abstention. Ignore IDs and timing.
"""
from collections import defaultdict, Counter
from itertools import combinations, product
from audit import DATA, check_case, one_arm, oracle

def ceiling(rows, actions):
    buckets = defaultdict(Counter)
    for prices, answer in rows:
        buckets[tuple(prices[i] for i in actions)][answer] += 1
    return sum(max(group.values()) for group in buckets.values())

def compare(rows):
    bounds = []
    for count in range(1, 4):
        best = max(ceiling(rows, actions) for actions in combinations(range(8), count))
        bounds.append(best)
    assert bounds[-1] == len(rows)
    return bounds

def domain():
    # Enumerate every allowed positive adjustment below the cap per input.
    for offers in product(range(1,30), repeat=3):
        prices = [oracle(offers, i) for i in range(8)]
        yield prices, prices.index(7606) if prices.count(7606)==1 else None

if __name__ == '__main__':
    cases = [check_case(DATA/f'qprod{i}',DATA/'deck.json') for i in range(1,9)]
    sample = [(row['prices'],row['pick']) for row in cases]
    assert [ceiling(sample,[i]) for i in range(8)] == one_arm(cases)
    assert compare(sample) == [5, 8, 8]
    print('PASS eight recorded cases, best 1/2/3 fixed observations in hindsight:', compare(sample))
    space = list(domain())
    best = compare(space)
    assert len(space)==29**3 and best[0] <= best[1] < len(space)
    assert ceiling(space,[1,2,4])==len(space)
    print('PASS arithmetic model only,',len(space),'triples, best 1/2/3 fixed observations:',best)
