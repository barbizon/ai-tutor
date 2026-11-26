# Week 9: Scaling and capacity
## Outcomes
- Estimate traffic, peak load and capacity from stated assumptions.
- Find the first bottleneck when load grows 10x and choose the right scaling move.
- Apply backpressure instead of letting overload collapse the system.
## Key terms (teach before asking)
- **Requests per second from users**: users x actions per user per day / 86,400 = average req/s; times a peak factor (3-10) = peak req/s. Example: chat app: 1M users x 40 messages/day = 460/s average, about 2,300/s at 5x peak.
- **Headroom target**: run components well below their limit (for example 60-70%) so spikes and failures do not break them. Example: chat app: a server that handles 1,000 req/s is planned for 650.
- **Vertical vs horizontal scaling**: vertical = a bigger machine; horizontal = more machines behind a load balancer (needs the service to be stateless, keeping no per-user data in memory). Example: chat app: web servers scale out; the single message database is the hard part.
- **N+1 redundancy**: enough machines to carry the peak even when one (N+1) or two (N+2) are down. Example: chat app: peak needs 4 servers, so run 5.
- **Hot spot (hot key)**: one key or row receives a disproportionate share of traffic and overloads one node. Example: chat app: one celebrity's profile read by millions.
- **Backpressure and load shedding**: backpressure tells producers to slow down (bounded queues, limits); load shedding deliberately rejects low-priority work to protect the core. Example: chat app: reject "typing" indicators at overload so messages still get through.
- **Autoscaling**: automatically adding machines on a metric; it cannot absorb a spike faster than machines take to start. Example: chat app: new servers need 3 minutes to boot, but the spike lasts 1.
- **Reserved vs on-demand capacity**: reserved = pay for fixed capacity at a discount; on-demand = pay per use at a higher rate. Example: chat app: reserve the baseline 4 servers, rent the rest during the evening peak.

## Learn
- Traffic estimation: users, actions per user, daily to per-second conversion, peak factor (peak is often 3-10x average).
- Capacity per component: requests per second per instance, headroom target (for example run at 60-70%), N+1 or N+2 redundancy.
- Vertical vs horizontal scaling; stateless services scale out, state is the hard part.
- Bottleneck hunting: CPU, memory, connections, database writes, a single hot key, a downstream limit.
- Hot spots: skewed keys, celebrity data, thundering herd on a cache key; remedies are splitting keys, caching, and request coalescing.
- Autoscaling: metric choice, scale-up delay, cold start; autoscaling cannot absorb a spike faster than instances start.
- Queue math: backlog = (arrival rate - service rate) x time; stability needs service rate above arrival rate.
- Backpressure: bounded queues, concurrency limits, rate limiting, load shedding, priority classes.
- Cost: capacity bought for peak vs elastic, reserved vs on demand.

## Worked example idea
A ticket sale: 200,000 users in 5 minutes. Convert to requests per second, compare with the capacity of each tier, find the database write path as the limit, and decide between a virtual waiting room, queueing writes or sharding.
## Practice
- **Deliverable**: a 10x capacity estimate with an ordered bottleneck list for a system you are given.
- **Format and size**: a table with 3-5 rows ordered by which breaks first: component | current peak load | capacity | at 10x | scaling move | cost note; above it 3-4 stated assumptions (users, actions, peak factor, headroom).
- **Format example (different topic)**: "Database writes | 400/s | cap 1,000 | 4,000 at 10x, exceeds | queue writes and batch | one extra node, moderate cost".
- **Judged on**: arithmetic is correct from stated assumptions; bottlenecks are ordered; each move has a cost.

## Evidence
Submit the estimate, defend at least two tradeoffs, and explain one failure mode.
## Rubric guidance
A strong answer shows:
- assumptions stated, peak separated from average, arithmetic correct;
- headroom and redundancy included in the capacity figure;
- bottlenecks identified by calculation, in the order they would hit;
- backpressure or shedding as an explicit part of the design;
- awareness that autoscaling has a delay.
Critical misconceptions that fail the gate:
- sizing for average load only;
- unbounded queues or retries that turn overload into a total outage.
## Tutor notes
- Tutor only. If conversions are shaky, practice one: 10 million actions a day is about 115 per second average.
- If the learner scales everything at once, ask which single component fails first and why.
- Accept rounded numbers with stated assumptions.
- Retest with a different workload, for example a video streaming launch or an end-of-month batch.
