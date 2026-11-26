# Week 9: Scaling and capacity
## Outcomes
- Estimate traffic, peak load and capacity from stated assumptions.
- Find the first bottleneck when load grows 10x and choose the right scaling move.
- Apply backpressure instead of letting overload collapse the system.
## Learn
- Traffic estimation: users, actions per user, daily to per-second conversion, peak factor (peak is often 3-10x average).
- Capacity per component: requests per second per instance, headroom target (for example run at 60-70%), N+1 or N+2 redundancy.
- Vertical vs horizontal scaling; stateless services scale out, state is the hard part.
- Bottleneck hunting: CPU, memory, connections, database writes, a single hot key, a downstream limit.
- Hot spots: skewed keys, celebrity data, thundering herd on a cache key; remedies are splitting keys, caching, and request coalescing.
- Autoscaling: metric choice, scale-up delay, cold start; autoscaling cannot absorb a spike faster than instances start.
- Backpressure: bounded queues, concurrency limits, rate limiting, load shedding, priority classes.
- Queue math: backlog = (arrival rate - service rate) x time; stability needs service rate above arrival rate.
- Cost: capacity bought for peak vs elastic, reserved vs on demand.
## Worked example idea
A ticket sale: 200,000 users in 5 minutes. Convert to requests per second, compare with the capacity of each tier, find the database write path as the limit, and decide between a virtual waiting room, queueing writes or sharding.
## Practice
Estimate capacity for 10x traffic on a given system and identify its bottlenecks in order, with a scaling move and a cost note for each.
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
