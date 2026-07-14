# Risk register

| Risk | Severity | Likelihood | Mitigation |
|---|---:|---:|---|
| AI-generated factual errors | Critical | High | source grounding, approval workflow, benchmark set, weak-evidence blocking |
| Source page mismatch | High | Medium | deterministic page/chunk checks and E2E tests |
| Users trust polished wrong questions | Critical | Medium | explicit quality status; no automatic approval of weak items |
| Direct competition from Memly | High | High | specialize in medical exam tasks, evidence, and prescription |
| Feature sprawl | High | High | P0/P1/P2 gates and non-goals |
| Low retention after novelty | Critical | High | daily prescription, five-minute sessions, D7 gate before expansion |
| PDF parsing failure | High | Medium | supported-format boundary, graceful OCR-needed state, retry |
| OCR/diagram complexity | High | High | defer until text-PDF product value is proven |
| AI cost growth | High | Medium | staged pipeline, caching, quality routing, cost per approved object |
| Copyright misuse | High | Medium | private-by-default storage, user attestation, no public source sharing |
| Patient information upload | Critical | Medium | warnings, detection heuristics later, deletion, logging minimization |
| Cross-tenant data leakage | Critical | Low/Medium | RLS migrations, integration tests, signed URLs |
| User edits overwritten | High | Medium | immutable generation candidates, user-edited protection |
| Review overload | High | High | time-budgeted prescription and new-item throttling |
| False confidence from self-rating | Medium | High | objective answer judgment + delayed recall metric |
| Founder spends too long building | High | High | beta after Phase 6 P0; stop/go gates |
| No distribution | Critical | Medium | founder-led medical cohort and seven-day challenge |
| Over-specialization | Medium | Medium | profile-based architecture while keeping initial messaging narrow |

The Phase 2–5 controls documented in [SECURITY.md](SECURITY.md) are implemented where stated. The Phase 6+ mitigations in this register are planned until implemented and verified.

P6-07 mitigation: the demo is repository-authored and labelled prepared educational material, excludes patient data and clinical decisions, and is copied into the same private owner path/RLS model as normal courses. Remaining release risk: no browser E2E runner; responsive/accessibility traversal is a documented manual check.

P6-P1-01 mitigation: taxonomy is versioned, user-reviewable metadata and not clinical advice, a correctness verdict, or mastery. Unknown legacy categories remain unclassified; rejected assignments are ineffective; user confirmation is not overwritten. Remaining risk: `medical-v1` labels and exam priorities require beta feedback and future expert review before broader medical coverage claims.

P6-P1-02 mitigation: deterministic, versioned routing exposes reasons and stores the exact profile/taxonomy decision context without source content. Unsupported formats fall back to Atomic Q&A and require review; protected objects are never overwritten. Remaining risk: heuristic long/multi-point detection and medical routing weights need blinded evaluation and beta feedback before being described as optimal.

P6-P1-03 mitigation: Cause/Effect requires explicit source causality in addition to taxonomy, strict normalized cause/effect inclusion, one relation, direction/answer agreement, and approved-grounded blocking. Association-only and ambiguous evidence falls back or needs review. Remaining risk: deterministic Japanese/English causal-marker coverage is intentionally conservative and needs blinded expert evaluation; it may under-generate valid implicit causality.

P6-P1-04 mitigation: Compare/Contrast requires two explicit source subjects, shared allowed axes, supported structured points, a meaningful difference, bounded scope, no answer leak, and approved-grounded blocking. Taxonomy alone and generic automatic routing cannot select it. Remaining risk: deterministic marker/lexical rules may under-route implicit but valid comparisons and require blinded expert calibration. Sequence Recall and clinical case types remain unimplemented.
