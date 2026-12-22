## Summary

<!-- Briefly describe what this PR changes and why. -->

## Scope

- [ ] `apps/web`
- [ ] `apps/api`
- [ ] `services/pricing-feed`
- [ ] `infra`
- [ ] `docs`
- [ ] `.github` / root config

## Checklist

- [ ] Changes stay within the relevant service ownership boundary.
- [ ] No real secrets, tokens, or `.env` files committed.
- [ ] Relevant checks run locally:
  - [ ] `npm run typecheck`
  - [ ] `npm run build`
  - [ ] `npm run test:api`
  - [ ] `pytest` (in `services/pricing-feed`)
- [ ] Docs / ADRs updated if architecture or contracts changed.

## Verification Notes

<!-- Commands run, screenshots (if UI changed), or follow-up items. -->
