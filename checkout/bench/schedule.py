"""Generate before provisioning. Use all permutations before repeating an order."""
import random,itertools
rng=random.SystemRandom()
seeds=iter(rng.sample(range(100,9500),20))
orders=list(itertools.permutations(('sql','resume','binary')))
series=[]
for n in (20000,300000):
    draws=orders+rng.sample(orders,4)
    rng.shuffle(draws)
    series.append([(n,next(seeds),','.join(order)) for order in draws])
for host in range(5):
    for round_id in range(4):
        size=(round_id+host)%2
        label='qr'+str(host+1)+str(round_id+1)
        print('b'+str(host+1),label,*series[size][2*host+round_id//2])
