# Changelog

One file per release, `v<version>.md`. Each file is the release notes
of that version and becomes the body of its GitHub release. The versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html); the sections follow
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/): Added, Changed, Deprecated, Removed,
Fixed, Security.

## Releasing

Every pull request from `staging` into `main` is a release, and it must add one file here. The
file's front matter decides the bump:

```markdown
---
bump: minor
---

### Added

- An interactive app, `aa tui`: chat with the assessor, pick the model, change every setting
  and run every workflow from one screen (#181)
```

| `bump` | When | Example |
|---|---|---|
| `major` | Something that worked stops working: a removed command or flag, a changed file or engagement format, a migration users must run. From 0.x a major goes to 1.0.0. | 0.4.2 to 1.0.0 |
| `minor` | New features, and changes that keep what worked working | 0.1.0 to 0.2.0 |
| `patch` | Only fixes, security fixes and documentation | 0.2.0 to 0.2.1 |

There is no default: a file without a `bump` fails the check.

1. On a branch from `staging`, write `changelog/next.md` like the example above.
2. Run `bun run release prepare`. It reads the bump, sets the new version in
   `apps/cli/package.json`, the desktop app's `package.json`, `tauri.conf.json` and `Cargo.toml`,
   `bun.lock` and `Cargo.lock`, and renames the file `changelog/v<version>.md`.
3. Merge that into `staging`, then open the pull request from `staging` into `main`.

CI's static checks job (part of the required verify check) fails a pull request into `main`
unless it adds exactly one such file, named for
the pull request's version, whose bump takes `main`'s version to that version, and the tag does
not exist yet (`bun run release check-pr --base origin/main` runs the same check locally). After
the merge, the Publish release workflow tags the merge commit, creates the GitHub release from
the file, and starts the Release workflow, which attaches the bundle. See
[docs/release.md](../docs/release.md).

Write for someone installing the tool and deciding whether to upgrade: what they can now do,
what behaves differently, what they must change. Leave out refactors nobody running it would
notice.
