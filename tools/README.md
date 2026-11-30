# Tools

Commands run by a maintainer. Services never import them.

- `clone/` copies the live Registry database into `dome_registry_v3_test`.
- `migrate/` turns that copy into v3 collections.

Both are dry run by default. Both need written approval before they touch the lab host.
