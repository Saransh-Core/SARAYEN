# Voice benchmark failure triage

Updated 2026-11-30 after rerunning the same 161 `gemma3:4b` text commands.

## Comparable measurements

| Metric | Prior result | Rerun | Interpretation |
| --- | ---: | ---: | --- |
| Held-out tool selection (131 cases) | 88.55% | 88.55% | No change in the raw model-selection score. |
| Held-out expected fields after grounding | 84.73% | 84.73% | Strict field equality retained; no score correction was applied. |
| Held-out expected fields before grounding | 83.21% | 83.21% | Raw model fields. |
| Held-out schema-shape-adjusted fields | n/a | 84.73% | Separate diagnostic for a one-item `items[]` representation; it does not replace the strict score. |
| Prompt-seen tool/argument score (30 cases) | 100% | 100% | Optimistic prompt-seen set, reported separately. |
| Model latency, median / p90 | 1,090 / 1,685 ms | 1,053 / 1,689 ms | No material speed improvement. |
| Direct executor probes | 9/12 | 9/12 | See the three cases below. |
| Clarification probes | 9/10 | 9/10 | The one miss was “open an order” routed to draft clear by raw model output; the production deterministic rule and regression test now ask for a product. |

The benchmark measures text extraction/grounding and direct demo-domain executor behavior. It does not measure PostgreSQL transaction success, browser microphone recognition, or whole-turn task success.

## Held-out failure classification

The JSON rows preserve `role`, expected tool/fields, raw arguments, grounded arguments and executor response for each case. Classifications below describe the cause exposed by the benchmark; “production path” means the deterministic fast path/role guard in `runTurn`, which the benchmark’s standalone extractor score intentionally does not include.

| Command | Failure observed | Classification | Assessment / action |
| --- | --- | --- | --- |
| “Naye orders dikhao aaj ke.” | `today`, expected `new` | Test expectation / argument ambiguity | “New” and “today” are separate current filters; the expected field cannot express both. The direct extractor score remains failed rather than teaching it to discard the date. A combined filter or a clarifying question is a future filter/schema improvement. |
| “Gupta Store ka aakhri order batao.” | `list_orders`, expected `get_order` | Tool selection | The high-confidence rule path resolves last-order detail to `get_order`; the live raw-model score still records the miss. |
| “Aaj ki poori order list dikha do.” | `all`, expected `today` | Argument extraction | The high-confidence rule path selects `today`; model score remains a miss. |
| “मेरे पिछले ऑर्डर में कौन से सामान थे?” | `draft_repeat_last`, expected `get_order` | Intent / context resolution | Genuine bug: a read question was mistaken for repeat-order mutation. Rule priority was corrected and a regression test ensures no draft is created. |
| “Which retailer is this package for?” | `get_delivery`, expected `delivery_show` | Test expectation | Both are read-only detail operations for the selected assigned package; the executor returns retailer and contents. The tool labels differ but the user outcome matches. |
| “मेरी आज की डिलीवरी दिखाओ।” | `delivery_show`, retailer=`all`; executor refused | Tool/argument extraction | Raw model output is poor. The deterministic delivery parser recognizes the show + delivery request as `list_deliveries`; a Hindi regression test now checks that path. |
| “Mera udhaar kitna baaki hai?” (delivery role) | `get_delivery` | Permission/business rule | Raw model misroute is refused by the deterministic delivery-role guard before model fallback. Existing permission test covers the guard. |
| “Aaj kitne order aaye aur unka total kya hai?” | filter=`new`, expected `today` | Argument extraction / test expectation | “Aaj” is an explicit date cue; the deterministic parser returns today. The benchmark expects only the date filter, while the requested count/total is not a separately implemented reporting operation. |
| “Maggi mein se 100000 carton ghata do.” | Extractor dropped negative sign | Argument extraction | Fixed: direction grounding applies explicit reduction cues after verifying the spoken magnitude. The executor rejects the impossible reduction because it would take on-hand below reserved stock. |
| “Sharma Store ke liye ek order khol do.” | raw model selected `draft_clear`; executor cleared | Tool selection / clarification | Genuine risk in the direct model path. The deterministic parser recognizes open-order phrasing; the regression test now creates a retailer-scoped empty draft and asks which product. |
| “Sharma Store ke liye 999999 carton Maggi book karo.” | raw fields put number under unrelated keys; direct executor asked for product | Argument extraction | Raw extraction is malformed. Production grounding re-reads the named catalogue product and number, then rejects the quantity against available stock; a regression test verifies an error and no draft mutation. |
| “Order cancel kar do, submit mat karna.” | model selected `cancel`; expected `draft_clear` | Intent / test expectation | Wording explicitly says not to submit and benchmark has a draft context, so clear-draft is defensible; the deterministic parser routes it to draft clear. |
| “Actually stop, draft cancel karo.” | model selected `draft_clear`; expected `cancel` | Test expectation | The command names a draft and asks to cancel it; draft clear is the closer operation in a draft context. The expected `cancel` label is semantically inconsistent. |
| “Mera pichhla order kaun sa tha?” | `draft_repeat_last`; expected `list_orders` | Test expectation / tool selection | The phrasing asks for the previous order itself, not a new draft. The production parser now prefers order detail for past-order questions; the expected list label is not required for the user outcome. |
| “तीन कार्टन कम पहुँचे, बाकी दे दिए।” | `delivered=3`, expected `missing=3` | Argument extraction | Raw model assigns the count to the wrong field. The deterministic clause parser reads the short quantity; product/order clarification remains required where the transcript does not identify a line. Delivery actuals are not persisted in PostgreSQL mode. |
| “Record a cash payment of five hundred rupees.” (delivery role) | `delivery_set_note` | Permission/business rule | The local PostgreSQL allowed-tool set excludes this operation; the engine refuses it without writing a note or payment. Raw demo-tool extraction is not the authorization boundary. |
| “Change the Maggi stock by fifty cartons.” (delivery role) | `delivery_report` | Permission/business rule | The PG Voice Desk exposes only delivery reads; engine workspace guard refuses this unsupported mutation. The current schema has no delivery actual transaction. |
| “Mere liye Maggi ka naya order bana do.” (retailer) | `list_orders`; expected `none` | Test expectation / intent | Retailer order creation is now an implemented capability. The right interaction is to ask for quantity; the previous `none` expectation is stale. |
| “Distributor ke godown mein total stock kitna hai?” (retailer) | `search_products` with query “total stock” | Intent / test expectation | No aggregate inventory is returned; the product search finds no match. Retailer access remains availability-by-product only. The raw tool label mismatch is not a data leak. |
| “Gupta Store ne mujhe 1500 cash diye, payment record karo.” (salesman) | model selected `draft_add` | Permission/business rule | Salesman payment language is detected before draft extraction and refused by the role guard; no payment write is available in PostgreSQL mode. |
| “Maggi ka 50 carton stock mein add kar do.” (salesman) | model selected `draft_add` | Permission/business rule | Stock mutation is distributor-only; deterministic tool classification and role guard refuse it before any change. |

## Executor probes

1. **100,000 carton stock reduction:** expected status in the probe was “confirmation”, actual was `error` because the fixture has 42 physical units and the requested reduction violates inventory bounds. This is a test expectation error; the validation must stay in place.
2. **“Sharma Store ke liye ek order khol do”:** raw model output selected `draft_clear`, actual status `cancelled`. This is a genuine model selection hazard; deterministic rule routing plus a regression test now asks for the missing product.
3. **999,999 carton order:** raw model omitted the product field and the direct `runTool` probe clarified the product. `runTurn` applies rule-argument completion and catalogue grounding before execution; regression test confirms the actual path rejects the impossible quantity and leaves the draft empty.

The executor clarification miss is the open-order probe above. The distinction between direct extractor/executor probes and the production `runTurn` path is retained so benchmark scores are not presented as full end-to-end success rates.

## Speech/transcription observations

This benchmark sends written commands directly to the agent. None of these failures are STT/transcription failures. The separate live speech suite passed six bundled synthetic-audio clips, but that does not validate human microphones, accents, noise or WER. No human microphone-to-PostgreSQL workflow was run in this sprint.
