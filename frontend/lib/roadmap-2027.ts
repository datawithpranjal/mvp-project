// Fictional project contracts from Product-reviewed preview SHA256 2e35021af914ecdbcfcdfa16dc99d7c875a0389b1cd8cf97080d52abd6273628.
export const labs = [
  [
    "Running Total by Date",
    "SQL · Beginner",
    "sql?lab=sql-coding-06-running-total-by-date"
  ],
  [
    "Why did last month’s territory revenue change?",
    "Data modelling · Intermediate",
    "data-modelling?lab=dm-historical-territory-001"
  ],
  [
    "Build a required-field reject list",
    "Python · Beginner",
    "python?lab=python-foundry-04-find-missing-required-fields"
  ],
  [
    "Deduplicate replayed event IDs",
    "Python · Beginner",
    "python?lab=python-foundry-03-deduplicate-event-ids"
  ],
  [
    "Recover a failed ADF copy",
    "Azure · Browser simulation",
    "azure"
  ],
  [
    "Recover a redelivered payment event",
    "GCP · Browser simulation",
    "gcp"
  ],
  [
    "Month-over-Month Growth",
    "SQL · Beginner",
    "sql?lab=sql-coding-08-month-over-month-growth"
  ]
] as const;

export const tracks = [
  [
    "First DE role",
    "Start with local SQL and Python. Finish with a small project another person can run."
  ],
  [
    "Switch from support",
    "Use what you know about incidents. Turn logs, alerts and recovery into a pipeline you can demonstrate."
  ],
  [
    "Working engineer",
    "Take an existing pipeline further with replay tests, performance evidence and model inputs you can reproduce."
  ]
] as const;

export const weeks = [
  [
    "SQL",
    "Define one delivery",
    "Count deliveries, not updates",
    "A parcel produces picked-up, out-for-delivery and delivered events. Your report needs one row per completed delivery.",
    0,
    "Load tracking.csv. Five rows, three marked delivered. How many deliveries would you pay for? Write a query and save your first count.",
    "Copy the last data row once to the end of the file. Run the same query on all six rows. Record both counts and explain any change.",
    "A before-and-after query and a diagram showing what one row represents."
  ],
  [
    "Modelling",
    "Rewind the clock",
    "Rebuild the 8 PM decision",
    "A delivery happened at 7:58 PM but first appeared at 8:07 PM. Reporting and dispatch need different counts.",
    1,
    "Use the three rows from the challenge. Write separate queries for what happened and what dispatch could see.",
    "Add a delivery at 7:59 PM that arrived at 8:15 PM. Test for four in the report and two at dispatch.",
    "Two named queries and a failing test for information that arrives after the decision."
  ],
  [
    "Python",
    "Load two hubs",
    "Keep bad records visible",
    "Two hubs send CSV files. Some rows have no delivery ID. Keep good rows usable and give every rejection a reason.",
    2,
    "Load two small fictional files into SQLite. Keep the source hub and filename with each row.",
    "Reject missing IDs. Check that accepted plus rejected rows equals the input count before deduplication.",
    "A repeatable load command, a reject sample and a reconciliation table."
  ],
  [
    "Git & AI",
    "Review a retry",
    "Catch a bad deduplication rule",
    "A hub resends its file. Some rows match exactly. Others have the same delivery ID but a different completion time.",
    3,
    "Draft or ask AI for a change that makes a second load safe. Test an exact replay and a conflicting time separately.",
    "Count exact repeats once. Flag conflicts when there is no reliable revision order. Review the change in Git.",
    "A small pull request with one rejected assumption and two tests that protect the fix."
  ],
  [
    "Operations",
    "Spot a missing file",
    "Distinguish zero from missing",
    "Both hubs owe a file by 8:10 PM. A header-only file is valid. A missing file means the report is incomplete.",
    4,
    "List the files due from A and B. Log each arrival by hub, filename, simulated receipt time and header check. Keep row available_at separate. At 8:10 PM, compare header-only B with missing B.",
    "Show a warning only for the missing file. Include the date, missing hub and last successful load.",
    "Two runs with the same row count and different health checks."
  ],
  [
    "Recovery",
    "Recover safely",
    "Replay only what failed",
    "Hub B arrives after the deadline. Recover the report without counting A again or rewriting the original decision.",
    5,
    "Stop after writing B but before recording success. Restart from that point and compare counts by hub.",
    "Before simulating late B again, save Week 2’s 8 PM dispatch IDs. At the stop, check B’s receipt and success log. Retry B twice. Compare stored keys, rejects and dispatch IDs before and after each retry.",
    "A short recovery guide covering the alert, the action, and how you know it worked."
  ],
  [
    "Design",
    "Choose a trade-off",
    "Decide what to rebuild",
    "One day needs a correction. Compare a full refresh with a smaller repair on the same fictional history.",
    6,
    "Build a week of totals. Correct day two and identify which daily and running totals depend on it.",
    "Run both strategies. Compare outputs and rows read. Explain why a running total affects later dates too.",
    "A measured comparison, the decision you made and a condition that would change it."
  ],
  [
    "Portfolio",
    "Defend the project",
    "Make your work reproducible",
    "Give another engineer enough evidence to run the project and challenge one of your decisions.",
    1,
    "Document the input contract, setup command and expected results. Test from a clean folder using fictional data.",
    "Record a two-minute walkthrough. Show the late event, the failing test and how you corrected it.",
    "A runnable repository and one honest résumé bullet identifying this as a personal project."
  ]
] as const;

export const focus = [
  [
    "Pick five junior openings. Turn one repeated responsibility into a question this report answers.",
    "Sketch both counts by hand first. Write down which timestamp is missing if only delivery time is provided.",
    "Use Python’s csv and sqlite3 modules. Include one empty file in your sample.",
    "Explain each changed line without looking at the assistant’s answer.",
    "Write a local check for both filenames before trying a scheduler.",
    "Log counts before and after retry so a reader can verify the recovery.",
    "Draw the path from CSV to report and justify one tool you left out.",
    "Match one project feature to a requirement in a job you would actually apply for."
  ],
  [
    "Map one anonymised support symptom to a check on this fictional delivery table.",
    "Build a timeline with event time, first visibility and detection time. Label what you knew at each point.",
    "Log the run ID and reason for each reject. Trace one bad row without using any customer data.",
    "Write the escalation note you would send when two timestamps conflict.",
    "Draft an alert with the affected report, next check and person responsible for the source.",
    "Separate “job restarted” from “all records recovered” in your incident notes.",
    "Give a stakeholder an update that states exactly which days may change after the correction.",
    "Separate your real support responsibilities from what you built in this project."
  ],
  [
    "Define a stable key for two hubs that reuse local delivery IDs. Add a collision test.",
    "Generate hourly snapshots and compare them against what a simulated online system actually logged.",
    "Version the input schema and show how an added column differs from a missing required column.",
    "Put the replay and conflict tests into a CI check and show that an unsafe change fails.",
    "Measure freshness separately from completeness and choose an alert threshold for each.",
    "Repeat the exercise with out-of-order updates and document what your checkpoint guarantees.",
    "Compare physical plans on a larger fixture. Record bytes scanned or shuffled and verify identical output.",
    "Defend one performance trade-off and explain how you prevent training data from using future information."
  ]
] as const;

export const files = {
  "tracking.csv": "delivery_id,status,event_at\nA,picked_up,19:12\nA,out_for_delivery,19:20\nA,delivered,19:42\nB,delivered,19:51\nA,delivered,19:42",
  "dispatch.csv": "delivery_id,delivered_at,available_at\nA,19:42,19:43\nB,19:51,19:52\nC,19:58,20:07\nD,19:59,20:15",
  "hub_a.csv": "hub,delivery_id,delivered_at,available_at\nA,A1,19:42,19:43\nA,A2,19:51,19:52\nA,,19:54,19:54",
  "hub_b.csv": "hub,delivery_id,delivered_at,available_at\nB,B1,19:58,20:07\nB,B2,19:59,20:15",
  "hub_b_retry.csv": "hub,delivery_id,delivered_at,available_at\nB,B1,19:58,20:07\nB,B2,20:05,20:15",
  "hub_b_empty.csv": "hub,delivery_id,delivered_at,available_at",
  "weekly.csv": "day,deliveries,corrected_deliveries\n2027-01-01,2,2\n2027-01-02,3,4\n2027-01-03,1,1\n2027-01-04,6,6\n2027-01-05,3,3\n2027-01-06,5,5\n2027-01-07,4,4"
} as const;

export const kits = [
  [
    "Five tracking events from the same day. All times are IST. Keep the original file for comparison.",
    "tracking.csv"
  ],
  [
    "Begin with rows A–C. Add D as a late update. All times are IST on the same day.",
    "dispatch.csv"
  ],
  [
    "Two hub files include one blank ID. Use each file’s name to trace rejects. Times are IST on one day.",
    "hub_a.csv",
    "hub_b.csv"
  ],
  [
    "Load B, then its retry. B1 repeats, while B2 changes. Neither file has an authoritative revision number.",
    "hub_b.csv",
    "hub_b_retry.csv"
  ],
  [
    "Use the empty B file for the zero-delivery case. Omit it for the missing-file case. The A file also contains a blank ID to reject.",
    "hub_a.csv",
    "hub_b_empty.csv"
  ],
  [
    "Load A and B, filtering missing IDs. Replay B after the simulated failure. All times are IST on the same day.",
    "hub_a.csv",
    "hub_b.csv"
  ],
  [
    "Compare daily totals and cumulative totals before and after the correction on January 2.",
    "weekly.csv"
  ],
  [
    "Use this sample to demonstrate why the two counts differ. Include both the input and expected output in your project.",
    "dispatch.csv"
  ]
] as const;
