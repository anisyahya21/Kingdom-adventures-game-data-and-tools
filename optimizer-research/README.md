# Community research

The browser builds stat targets and simulates battles. The Vercel route /optimizer-research/v1 proxies a Neon Function. Only hashes, seven numeric stats and fixed-seed cumulative scores are stored. No account IDs, inventories, names, profiles or replays are in the archive. Contributions are community results with consistency checks, without a second server simulation. Startup and query failures fall back to local fights.

The function runs index.mjs as optimizer in the separate KA Optimizer Research project. Set RESEARCH_DB to the branch's restricted optimizer_api connection as a Neon function secret. Keep this secret out of Git and Vite. SQL migrations in db are already applied on main and schema-test. For an empty replacement project first create a read-only role named optimizer_api scoped to the empty public schema, then install the numbered migrations as owner. Never apply them to the website account database.

## Retention

The scheduled archive workflow takes up to twenty packs of 2,048 results last changed over seven days ago. The workflow identity must belong to this repository's main branch. For each pack the workflow compresses the results and pushes to the optimizer-archive branch. The workflow and the function independently verify the SHA-256 digest of the copy at the immutable GitHub revision. Only matching unchanged records move off the recent results table. Newly extended scores remain in Neon. A failed transfer leaves the source available for the next run. Keep that branch and its history accessible. It is the durable archive.

Neon retains a small prefix index to find archived packs, plus the best 128/512-fight targets. A prefix hit only selects a pack. Reuse requires the exact full build and scenario hashes. Missing or unreachable archives cause local simulation. There is a 450 MiB soft write stop for the recent results table. Archived indexes, retained targets and Git history also consume space. This design does not provide unlimited storage.

Run node --test optimizer-research/archive.test.mjs to test a failed verification followed by retry and two verified publications against a local disposable Git repository. The SQL test scripts are for an isolated test branch only. Changes to the function require deploying it separately. Changing the simulator, preparation or consumable logic must change the scenario key in src/lib/optimizer-research.ts.
