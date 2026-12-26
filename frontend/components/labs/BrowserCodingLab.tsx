"use client";

import { CHALLENGE_KEY } from "../../lib/free-sql-challenge";

import { useEffect, useMemo, useRef, useState } from "react";

import {
  BrowserSqlError,
  runReadOnlySql,
  validateSqlOutput,
  type BrowserSqlResultTable
} from "../../lib/browser-sql";
import {
  ApiDecodeError,
  ApiError,
  ApiTransportError,
  getLearnerProgress,
  getPythonLabSolution,
  saveLearnerAttempt,
  saveLearnerDraft,
  validatePysparkScenario,
  validatePythonLab
} from "../../lib/api";
import { trackEvent } from "../../lib/analytics";
import { AUTH_UPDATED_EVENT, getAuthToken, getCurrentUser } from "../../lib/auth";
import { codingProgressFromRemote } from "../../lib/learner-progress";
import { sendUsageEvent } from "../../lib/usage";
import { handleTextareaTabKeyDown } from "../../lib/textarea-tab";
import { checkGuidedSqlLab } from "../../lib/guided-sql-check";
import { isSqlSalaryEntry, sqlSalarySampleMessage, sqlSalaryFullMessage } from "../../lib/sql-workspace-clarity";
import { CodingDraftSession, chooseSavedCodingDraft, sameCodingAnswers, type CodingDraftConflict } from "../../lib/coding-draft-conflicts";
import { usePremiumEntitlement } from "../../lib/use-premium-entitlement";
import {
  formatTrackLabel,
  getCodingLabs,
  type CodingLab,
  type CodingLabTable,
  type CodingLabTrack,
  type PythonTestCase,
  type SqlTestCase
} from "../../lib/coding-labs";
import type { LearnerDraftRequest, QueryResult } from "../../lib/types";
import { CodingSyncFeedback, confirmCodingDraft, type CodingSyncDetails, type SyncTrigger } from "../../lib/coding-sync-feedback";
import { CodingSyncStatus } from "./CodingSyncStatus";
import { isPythonIntroLab, isPythonIntroStarter, pythonIntroError, pythonIntroSampleSuccess, type PythonCheckPhase, type PythonIntroError } from "../../lib/python-intro-feedback";
import {
  getCodingLabDrafts,
  getCodingLabProgressMap,
  getLastCodingLab,
  migrateGuestCodingLabStateToUser,
  recordCodingLabAttempt,
  saveCodingLabDraft,
  saveLastCodingLab,
  type CodingLabProgress
} from "../../lib/coding-lab-session";
import { AuthDialog } from "../auth-dialog";
import { rememberAuthIntent } from "../../lib/auth-flow";
import { useAuthContinuation, useAuthDraftFlush } from "../../lib/use-auth-continuation";
import { PremiumAccessBadge } from "../premium-access-badge";
import { PremiumLockedPreview } from "../premium-locked-preview";
import { getPracticeStatus, PracticeStatusBadge } from "../practice-status-badge";
import { TrackedLink } from "../tracked-link";

const SQL_LATEST_ORDER_TASK = "Return one latest order per customer. Choose the newest order_date. If dates tie, choose the highest order_id. Return customer_id, order_id, order_date and amount.";
const SQL_DEPARTMENT_AVERAGE_TASK = "Find employees who earn more than the average salary in their own department. Leave out anyone earning exactly that average. Return one row per qualifying employee with emp_id, emp_name, department and salary.";

interface PythonTestResult {
  name: string;
  passed: boolean;
  message?: string;
  actual: unknown;
  expected: unknown;
}

interface SqlCaseResult {
  name: string;
  description: string;
  passed: boolean;
  actual: BrowserSqlResultTable;
  expected: BrowserSqlResultTable;
}

interface ReviewKeywordResult {
  keyword: string;
  matched: boolean;
}

interface PysparkCaseResult {
  name: string;
  passed: boolean;
  message: string;
  actual?: BrowserSqlResultTable;
  expected?: BrowserSqlResultTable;
}

interface LabRunResult {
  passed: boolean | null;
  status?: "query_error" | "unavailable";
  message: string;
  table?: BrowserSqlResultTable;
  sqlResults?: SqlCaseResult[];
  pythonResults?: PythonTestResult[];
  pysparkResults?: PysparkCaseResult[];
  score?: number;
  reviewResults?: ReviewKeywordResult[];
}

type ProgressFilter = "All" | "In progress" | "Done" | "New";
type ResultMode = "sample" | "full" | null;
type LabOperation = {
  action: "sample" | "submit";
  slug: string;
  track: CodingLabTrack;
  answer: string;
  token: string | null;
  userId: string | undefined;
};

function pysparkUnavailableResult(lab: CodingLab, error: unknown): LabRunResult | undefined {
  if (lab.validationMode !== "pyspark" || !(
    error instanceof ApiTransportError || error instanceof ApiDecodeError ||
    (error instanceof ApiError && error.status >= 500)
  )) return undefined;

  return {
    passed: null,
    status: "unavailable",
    message: "PySpark checking is temporarily unavailable. No result is available for this check. Keep your code and try again shortly."
  };
}

function clearLabGradingMessage(message: string): string {
  const suffix = [
    "Not correct yet. Review the result details, fix the answer, and submit again.",
    "Your query matched the tested datasets. Continue when you are ready; this is practice, not proof of independent mastery.",
    "Correct. Passed full validation and edge-case checks. Use Next question when you are ready.",
    "Correct. Passed full validation and edge-case checks.",
    "Your query matched the two configured salary-ranking datasets. Use Next question when you are ready.",
    "Your code matched this lab's configured example. Use Next question when you are ready."
  ].find((grade) => message.endsWith(grade));
  return suffix ? message.slice(0, -suffix.length).trimEnd() : message;
}

const PYTHON_SCOPE_LAB_SLUG = "python-foundry-03-deduplicate-event-ids";
const PYTHON_SCOPE_CAMPAIGN = "python-scope-2026-10";
const PYTHON_SCOPE_CONTENT = "python-scope-video";
const PYTHON_SCOPE_PRICING_HREF =
  "/pricing?utm_source=youtube&utm_medium=in_product&utm_campaign=python-scope-2026-10&utm_content=python-scope-video#unlock-premium";

declare global {
  interface Window {
    loadPyodide?: (options: { indexURL: string }) => Promise<{
      runPythonAsync: (code: string) => Promise<unknown>;
    }>;
    __dataFoundryPyodide?: Promise<{
      runPythonAsync: (code: string) => Promise<unknown>;
    }>;
  }
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error(`Failed to load ${src}`)), {
        once: true
      });
      if (window.loadPyodide) resolve();
      return;
    }

    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(script);
  });
}

async function getPyodide() {
  if (!window.__dataFoundryPyodide) {
    window.__dataFoundryPyodide = loadScript(
      "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/pyodide.js"
    ).then(async () => {
      if (!window.loadPyodide) {
        throw new Error("Pyodide did not load correctly.");
      }
      return window.loadPyodide({
        indexURL: "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/"
      });
    });
  }
  return window.__dataFoundryPyodide;
}

async function runSqlLab(lab: CodingLab, answer: string): Promise<LabRunResult> {
  if (lab.practiceGuidance) return checkGuidedSqlLab(lab, answer, "full");
  if (!lab.expectedSql) {
    return {
      passed: null,
      message: "This lab cannot be validated yet. Please choose another question or contact support."
    };
  }

  const validationCases: SqlTestCase[] = [
    {
      name: "Visible sample data",
      description: "Checks the query against the sample data shown in the lab.",
      tables: lab.tables,
      expectedSql: lab.expectedSql
    },
    ...(lab.sqlTestCases ?? [])
  ];

  const sqlResults: SqlCaseResult[] = [];
  for (const validationCase of validationCases) {
    const result = await validateSqlOutput(
      validationCase.tables,
      answer,
      validationCase.expectedSql ?? lab.expectedSql
    );
    sqlResults.push({
      name: validationCase.name,
      description: validationCase.description,
      passed: result.passed,
      actual: result.actual,
      expected: result.expected
    });
  }

  const passed = sqlResults.every((result) => result.passed);
  const passedCount = sqlResults.filter((result) => result.passed).length;

  return {
    passed,
    message: isSqlSalaryEntry(lab)
      ? sqlSalaryFullMessage(passed, passedCount, sqlResults.length)
      : passed
      ? `Correct. Your query passed all ${sqlResults.length} validation cases, including edge cases.`
      : `Not yet. ${passedCount}/${sqlResults.length} validation cases passed. Compare columns, grain, filters, joins, NULL handling, and tie behavior.`,
    table: sqlResults[0]?.actual,
    sqlResults
  };
}

function buildPythonHarness(lab: CodingLab, testCases: PythonTestCase[] = lab.testCases ?? []) {
  return `
import json

_function_name = ${JSON.stringify(lab.functionName)}
_test_cases = json.loads(${JSON.stringify(JSON.stringify(testCases))})

if _function_name not in globals() or not callable(globals()[_function_name]):
    raise AssertionError(f"Define a function named {_function_name}.")

_fn = globals()[_function_name]
_results = []

for _case in _test_cases:
    _actual = _fn(*_case["args"])
    if hasattr(_actual, "__iter__") and not isinstance(_actual, (str, bytes, dict, list, tuple, set)):
        _actual = list(_actual)
    if isinstance(_actual, tuple):
        _actual = list(_actual)
    _expected = _case["expected"]
    _results.append({
        "name": _case["name"],
        "passed": _actual == _expected,
        "actual": _actual,
        "expected": _expected
    })

json.dumps(_results, default=str)
`;
}

async function runPythonLab(
  lab: CodingLab,
  answer: string,
  testCases: PythonTestCase[] = lab.testCases ?? [],
  mode: "sample" | "hidden" = "sample",
  authToken?: string | null,
  onPhase?: (phase: PythonCheckPhase) => void
): Promise<LabRunResult> {
  // Guest samples use the existing browser runtime and public example only.
  // Do not expose the server-side Python process runner to anonymous requests.
  if (lab.serverValidation === "python" && !(lab.isFree && mode === "sample" && !authToken)) {
    const validation = await validatePythonLab(lab.slug, {
      code: answer,
      mode
    }, authToken);

    return {
      passed: validation.passed,
      message:
        mode === "sample"
          ? validation.passed
            ? "Sample check passed. Submit your answer to run hidden edge-case validation."
            : validation.message
          : validation.passed
            ? "Correct. Your Python function passed the visible sample and hidden edge-case checks."
            : validation.message,
      pythonResults: validation.tests
    };
  }

  if (!lab.functionName || !testCases.length) {
    return {
      passed: null,
      message: "This lab cannot be validated yet. Please choose another question or contact support."
    };
  }

  onPhase?.("preparing");
  const pyodide = await getPyodide();
  onPhase?.("checking");
  const raw = await pyodide.runPythonAsync(`${answer}\n\n${buildPythonHarness(lab, testCases)}`);
  const pythonResults = JSON.parse(String(raw)) as PythonTestResult[];
  const passed = pythonResults.every((result) => result.passed);

  return {
    passed,
    message: passed
      ? "Correct. Your Python function passed all validation checks."
      : "Some tests failed. Look at the failing input/output and tighten your edge-case handling.",
    pythonResults
  };
}

function queryResultToBrowserTable(table?: QueryResult | null): BrowserSqlResultTable | undefined {
  if (!table) return undefined;
  return {
    columns: table.columns,
    rows: table.rows
  };
}

async function runPysparkLab(
  lab: CodingLab,
  answer: string,
  mode: "sample" | "hidden",
  authToken?: string | null
): Promise<LabRunResult> {
  const validation = await validatePysparkScenario(lab.slug, {
    code: answer,
    mode
  }, authToken);

  const pysparkResults: PysparkCaseResult[] = validation.tests.map((test) => ({
    name: test.name,
    passed: test.passed,
    message: test.message,
    actual: queryResultToBrowserTable(test.actual_output),
    expected: queryResultToBrowserTable(test.expected_output)
  }));

  return {
    passed: validation.passed,
    message:
      mode === "sample"
        ? validation.passed
          ? "Sample check passed. Submit your answer to run the hidden production-style validation cases."
          : validation.message
        : validation.passed
          ? "Correct. Your PySpark fix passed the hidden validation cases."
          : validation.message,
    pysparkResults
  };
}

function evaluateCodeReviewLab(lab: CodingLab, answer: string): LabRunResult {
  const normalizedAnswer = answer.toLowerCase();
  const keywords =
    lab.validationKeywords && lab.validationKeywords.length > 0
      ? lab.validationKeywords
      : lab.topicTags;

  const reviewResults = keywords.map((keyword) => ({
    keyword,
    matched: normalizedAnswer.includes(keyword.toLowerCase())
  }));
  const matchedCount = reviewResults.filter((result) => result.matched).length;
  const answerLooksSubstantial = answer.replace(/\s/g, "").length >= 140;
  const keywordScore = keywords.length > 0 ? Math.round((matchedCount / keywords.length) * 80) : 50;
  const score = Math.min(100, keywordScore + (answerLooksSubstantial ? 20 : 0));
  const passed = score >= 70;

  return {
    passed,
    score,
    reviewResults,
    message: passed
      ? `Good production fix. Your answer hit ${matchedCount}/${keywords.length} expected PySpark concepts and scored ${score}/100.`
      : `Not complete yet. Your answer hit ${matchedCount}/${keywords.length} expected PySpark concepts and scored ${score}/100. Add the missing Spark API, edge-case handling, and production trade-off.`
  };
}

function formatPythonValue(value: unknown): string {
  if (value === null) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => formatPythonValue(item)).join(", ")}]`;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    return `{${entries
      .map(([key, item]) => `${JSON.stringify(key)}: ${formatPythonValue(item)}`)
      .join(", ")}}`;
  }
  return String(value);
}

function formatPythonCall(functionName: string | undefined, args: unknown[]): string {
  return `${functionName || "solution"}(${args
    .map((argument) => formatPythonValue(argument))
    .join(", ")})`;
}

function getReferenceLabels(track: CodingLabTrack) {
  if (track === "python") {
    return {
      tab: "Examples",
      sourceTitle: "Sample input",
      sourceDescription: "Visible function calls your solution should handle.",
      targetTitle: "Expected output",
      targetDescription: "What each visible function call should return."
    };
  }
  if (track === "pyspark") {
    return {
      tab: "DataFrames",
      sourceTitle: "Input DataFrame(s)",
      sourceDescription: "The input rows and schema available to your transformation.",
      targetTitle: "Expected DataFrame",
      targetDescription: "The rows, columns, and behavior your transformation should produce."
    };
  }
  return {
    tab: "Data",
    sourceTitle: "Source tables",
    sourceDescription: "The tables and rows available to your query.",
    targetTitle: "Expected result",
    targetDescription: "The exact result set your query should return."
  };
}

export function BrowserCodingLab({ track }: { track: CodingLabTrack }) {
  const labs = useMemo(() => getCodingLabs(track), [track]);
  const { hasPremiumAccess, status: premiumStatus } = usePremiumEntitlement();
  const workspaceRef = useRef<HTMLElement | null>(null);
  const sqlHelpRef = useRef<HTMLDetailsElement | null>(null);
  const sqlHelpSummaryRef = useRef<HTMLElement | null>(null);
  const [selectedSlug, setSelectedSlug] = useState(labs[0]?.slug ?? "");
  const selectedLab = labs.find((lab) => lab.slug === selectedSlug) ?? labs[0];
  const [isLibraryMode, setIsLibraryMode] = useState(true);
  const [referenceTab, setReferenceTab] = useState<"task" | "data" | "help">("task");
  const [mobileReferenceOpen, setMobileReferenceOpen] = useState(false);
  const [workspaceFocusNonce, setWorkspaceFocusNonce] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [hintCount, setHintCount] = useState(0);
  const [showSolution, setShowSolution] = useState(false);
  const [result, setResult] = useState<LabRunResult | null>(null);
  const [resultMode, setResultMode] = useState<ResultMode>(null);
  const [runningAction, setRunningAction] = useState<LabOperation["action"] | null>(null);
  const isRunning = runningAction !== null;
  const operationRef = useRef<LabOperation | null>(null);
  const visibleResultOwnerRef = useRef<Pick<LabOperation, "slug" | "track" | "answer" | "userId"> | null>(null);
  const feedbackUserIdRef = useRef(getCurrentUser()?.id);
  const dismissedResultsRef = useRef(new Set<string>());
  const [pythonPhase, setPythonPhase] = useState<{ slug: string; phase: PythonCheckPhase } | null>(null);
  const [pythonError, setPythonError] = useState<{ result: LabRunResult; presentation: PythonIntroError } | null>(null);
  const [entryCampaign, setEntryCampaign] = useState("");
  const [entryContent, setEntryContent] = useState("");
  const [topic, setTopic] = useState("All");
  const [difficulty, setDifficulty] = useState("All");
  const [progressFilter, setProgressFilter] = useState<ProgressFilter>("All");
  const [progressMap, setProgressMap] = useState<Record<string, CodingLabProgress>>({});
  const [expectedPreview, setExpectedPreview] = useState<BrowserSqlResultTable | null>(null);
  const [expectedPreviewError, setExpectedPreviewError] = useState("");
  const [workspaceMessage, setWorkspaceMessage] = useState("");
  const [draftsLoaded, setDraftsLoaded] = useState(false);
  const [saveStatus, setSaveStatus] = useState("Preparing save...");
  const [syncDetails, setSyncDetails] = useState<CodingSyncDetails>();
  const syncFeedbackRef = useRef<CodingSyncFeedback | null>(null);
  if (!syncFeedbackRef.current) syncFeedbackRef.current = new CodingSyncFeedback(setSyncDetails);
  const syncFeedback = syncFeedbackRef.current;
  const selectedSlugRef = useRef(selectedSlug);
  selectedSlugRef.current = selectedSlug;
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const trackRef = useRef(track);
  trackRef.current = track;
  const [loadRetryEpoch, setLoadRetryEpoch] = useState(0);
  const nextLoadTriggerRef = useRef<SyncTrigger>("initial");
  const retryLoadRef = useRef<(() => void) | null>(null);
  const retryDraftRef = useRef<(() => void) | null>(null);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [serverSolutions, setServerSolutions] = useState<
    Record<string, { solutionCode: string; explanation: string }>
  >({});
  const [isLoadingSolution, setIsLoadingSolution] = useState(false);
  const [solutionError, setSolutionError] = useState("");
  const [persistenceReady, setPersistenceReady] = useState(false);
  const [authEpoch, setAuthEpoch] = useState(0);
  const [remoteProgress, setRemoteProgress] = useState<Record<string, { latestResult?: unknown; answer?: string; ownerId?: string }>>({});
  const draftRevisionRef = useRef<Record<string, number>>({});
  const draftSessionRef = useRef<CodingDraftSession | null>(null);
  const localDraftSnapshotRef = useRef<{ scope: string; answers: Record<string, string> } | null>(null);
  const [draftConflicts, setDraftConflicts] = useState<Record<string, CodingDraftConflict>>({});
  const pendingAttemptRef = useRef<Record<string, { answer: string; key: string }>>({});
  const referenceLabels = getReferenceLabels(track);

  function clearSyncFeedback() {
    syncFeedback.reset();
    retryLoadRef.current = null;
    retryDraftRef.current = null;
  }

  function currentEditorAnswer(slug: string) {
    return answersRef.current[slug] ?? labs.find((lab) => lab.slug === slug)?.starterCode;
  }

  function operationAccountCurrent(operation: LabOperation) {
    return getAuthToken() === operation.token && getCurrentUser()?.id === operation.userId;
  }

  function operationVisible(operation: LabOperation) {
    return operationRef.current === operation && trackRef.current === operation.track &&
      selectedSlugRef.current === operation.slug && currentEditorAnswer(operation.slug) === operation.answer &&
      operationAccountCurrent(operation);
  }

  function visibleFeedbackMatches(saved: Record<string, string> = answersRef.current) {
    const owner = visibleResultOwnerRef.current;
    return !owner || (owner.userId === getCurrentUser()?.id && owner.track === trackRef.current &&
      owner.slug === selectedSlugRef.current && owner.answer ===
        (saved[owner.slug] ?? labs.find((lab) => lab.slug === owner.slug)?.starterCode));
  }

  function clearStaleVisibleFeedback(saved: Record<string, string> = answersRef.current) {
    const owner = visibleResultOwnerRef.current;
    if (!owner || visibleFeedbackMatches(saved)) return;
    visibleResultOwnerRef.current = null;
    setResult(null);
    setResultMode(null);
    setPythonPhase(null);
    setPythonError(null);
    setWorkspaceMessage(owner.userId !== getCurrentUser()?.id ? "" : clearLabGradingMessage);
  }

  function invalidateLabOperation() {
    operationRef.current = null;
    visibleResultOwnerRef.current = null;
    setRunningAction(null);
    setPythonPhase(null);
    setPythonError(null);
    setResult(null);
    setResultMode(null);
  }

  function dismissSavedResult() {
    dismissedResultsRef.current.add(`${getCurrentUser()?.id ?? "guest"}:${track}:${selectedLab.slug}`);
  }

  function restoreSavedResult() {
    if (!draftsLoaded || !selectedLab || operationRef.current || result) return;
    const key = `${getCurrentUser()?.id ?? "guest"}:${track}:${selectedLab.slug}`;
    const remote = remoteProgress[selectedLab.slug];
    // Unversioned local history still supplies progress, never a grade for new code.
    if (!dismissedResultsRef.current.has(key) && remote?.latestResult &&
        remote.ownerId === getCurrentUser()?.id && typeof remote.answer === "string" &&
        remote.answer === currentEditorAnswer(selectedLab.slug)) {
      visibleResultOwnerRef.current = { slug: selectedLab.slug, track, answer: remote.answer, userId: remote.ownerId };
      setResult(remote.latestResult as LabRunResult);
    }
  }

  function beginLabOperation(action: LabOperation["action"]) {
    if (operationRef.current) return null;
    dismissSavedResult();
    const operation: LabOperation = {
      action, slug: selectedLab.slug, track, answer,
      token: getAuthToken(), userId: getCurrentUser()?.id
    };
    operationRef.current = operation;
    setRunningAction(action);
    setPythonError(null);
    setWorkspaceMessage(clearLabGradingMessage);
    return operation;
  }

  function finishLabOperation(operation: LabOperation) {
    if (operationRef.current !== operation) return;
    operationRef.current = null;
    setPythonPhase(null);
    setRunningAction(null);
  }

  function showOperationResult(operation: LabOperation, value: LabRunResult | null) {
    if (operationVisible(operation)) {
      const { slug, track, answer, userId } = operation;
      visibleResultOwnerRef.current = { slug, track, answer, userId };
      setResult(value);
    }
  }

  function showOperationMessage(operation: LabOperation, value: string) {
    if (operationVisible(operation)) setWorkspaceMessage(value);
  }

  useEffect(() => {
    invalidateLabOperation();
    return () => { operationRef.current = null; };
  }, [track]);

  function syncGuard(token: string, slug: string, code?: string, revision?: number) {
    const userId = getCurrentUser()?.id;
    const session = draftSessionRef.current;
    const operationTrack = track;
    return () => getAuthToken() === token && getCurrentUser()?.id === userId &&
      trackRef.current === operationTrack && selectedSlugRef.current === slug &&
      draftSessionRef.current === session && !session?.conflicts[slug] &&
      (code === undefined || currentEditorAnswer(slug) === code) &&
      (revision === undefined || draftRevisionRef.current[slug] === revision);
  }

  async function syncAccountDraft(token: string, slug: string, code: string, payload: LearnerDraftRequest, trigger: SyncTrigger, manualRetry = false) {
    const visible = selectedSlugRef.current === slug && currentEditorAnswer(slug) === code;
    if (visible) draftRevisionRef.current[slug] = payload.client_revision;
    const current = syncGuard(token, slug, code, payload.client_revision);
    const feedback = visible ? syncFeedback.begin("draft-save", trigger, current, manualRetry) : null;
    if (visible) retryDraftRef.current = () => {
      if (syncFeedback.pending || !current()) return;
      void syncAccountDraft(token, slug, code, payload, "manual", true);
    };
    try {
      const response = await saveLearnerDraft(token, `coding_lab:${track}`, slug, payload);
      confirmCodingDraft(response, `coding_lab:${track}`, slug, payload);
      feedback?.success();
    } catch (error) {
      feedback?.failure(error);
    }
  }

  function reconcileAnswers(saved: Record<string, string>) {
    const user = getCurrentUser();
    const scope = user ? `user-${user.id}` : "guest";
    if (draftSessionRef.current?.scope !== scope) {
      let recoveryStorage: Storage | undefined;
      try { recoveryStorage = window.sessionStorage; } catch { /* Recovery notice covers unavailable storage. */ }
      draftSessionRef.current = new CodingDraftSession(scope, recoveryStorage);
    }
    const session = draftSessionRef.current;
    const next = session.reconcile(saved);
    clearStaleVisibleFeedback(next);
    if (operationRef.current && (next[operationRef.current.slug] ?? labs.find((lab) => lab.slug === operationRef.current?.slug)?.starterCode) !== operationRef.current.answer) {
      invalidateLabOperation();
    }
    answersRef.current = next;
    setAnswers((current) => sameCodingAnswers(current, next) ? current : next);
    setDraftConflicts(session.conflicts);
    if (session.conflicts[selectedSlugRef.current]) clearSyncFeedback();
    return session;
  }

  function refreshSavedDrafts(drafts = getCodingLabDrafts()) {
    const saved = Object.fromEntries(Object.entries(drafts).map(([slug, draft]) => [slug, draft.code]));
    const user = getCurrentUser();
    const scope = user ? `user-${user.id}` : "guest";
    const previous = localDraftSnapshotRef.current;
    // Account hydration may be newer than the local recovery copy. Only a changed
    // local snapshot is an external update; rereading it must not undo account sync.
    if (draftSessionRef.current?.scope === scope && previous?.scope === scope && sameCodingAnswers(previous.answers, saved)) {
      return draftSessionRef.current;
    }
    localDraftSnapshotRef.current = { scope, answers: saved };
    return reconcileAnswers(saved);
  }

  function saveLocalDraft(slug: string, code: string, keepConflict = false) {
    const previousConflict = draftSessionRef.current?.conflicts[slug];
    const session = refreshSavedDrafts();
    const conflict = session.conflicts[slug];
    if (conflict && (!keepConflict || conflict.savedCode !== previousConflict?.savedCode)) return null;
    // Refresh can synchronise a clean tab before its click/flush handler runs.
    if (!conflict && !session.canAutosave(slug, code) && getCodingLabDrafts()[slug]?.code !== code) return null;
    try {
      const draft = saveCodingLabDraft(slug, code);
      session.saved(slug, code);
      setDraftConflicts(session.conflicts);
      setSaveStatus("Saved on this device");
      return draft;
    } catch {
      clearSyncFeedback();
      setSaveStatus("Device save failed — copy your draft, then retry save");
      return null;
    }
  }

  useEffect(() => {
    const syncAuth = (event: Event) => {
      // A challenge update in a different tab must not rehydrate an editor mid-keystroke.
      if (event instanceof StorageEvent && event.key?.startsWith(CHALLENGE_KEY + ":")) return;
      clearSyncFeedback();
      const userId = getCurrentUser()?.id;
      if (feedbackUserIdRef.current !== userId) {
        feedbackUserIdRef.current = userId;
        invalidateLabOperation();
        setWorkspaceMessage("");
      } else if (operationRef.current && !operationAccountCurrent(operationRef.current)) invalidateLabOperation();
      setAuthEpoch((value) => value + 1);
    };
    window.addEventListener(AUTH_UPDATED_EVENT, syncAuth);
    window.addEventListener("storage", syncAuth);
    return () => {
      window.removeEventListener(AUTH_UPDATED_EVENT, syncAuth);
      window.removeEventListener("storage", syncAuth);
    };
  }, []);

  const topics = useMemo(() => {
    const all = new Set<string>();
    labs.forEach((lab) => lab.topicTags.forEach((tag) => all.add(tag)));
    return ["All", ...Array.from(all).sort()];
  }, [labs]);

  const progressStats = useMemo(() => {
    const completed = labs.filter((lab) => progressMap[lab.slug]?.completed).length;
    const attempted = labs.filter((lab) =>
      !progressMap[lab.slug]?.completed &&
      ((progressMap[lab.slug]?.attemptCount ?? 0) > 0 || Boolean(answers[lab.slug]))
    ).length;
    return {
      attempted,
      completed,
      notStarted: Math.max(0, labs.length - attempted - completed)
    };
  }, [answers, labs, progressMap]);

  const progressFilterOptions: Array<{ label: ProgressFilter; count: number }> = [
    { label: "All", count: labs.length },
    { label: "In progress", count: progressStats.attempted },
    { label: "Done", count: progressStats.completed },
    { label: "New", count: progressStats.notStarted }
  ];

  const filteredLabs = labs.filter((lab) => {
    const topicMatches = topic === "All" || lab.topicTags.includes(topic);
    const difficultyMatches = difficulty === "All" || lab.difficulty === difficulty;
    const labProgress = progressMap[lab.slug];
    const attemptCount = labProgress?.attemptCount ?? 0;
    const hasDraft = Boolean(answers[lab.slug]);
    const progressMatches =
      progressFilter === "All" ||
      (progressFilter === "In progress" && !labProgress?.completed && (attemptCount > 0 || hasDraft)) ||
      (progressFilter === "Done" && Boolean(labProgress?.completed)) ||
      (progressFilter === "New" && !labProgress?.completed && attemptCount === 0 && !hasDraft);
    return topicMatches && difficultyMatches && progressMatches;
  });

  useEffect(() => {
    let cancelled = false;
    setExpectedPreview(null);
    setExpectedPreviewError("");

    if (!selectedLab) return;
    if (selectedLab.track !== "sql" || !selectedLab.expectedSql) return;

    runReadOnlySql(selectedLab.tables, selectedLab.expectedSql)
      .then((table) => {
        if (!cancelled) setExpectedPreview(table);
      })
      .catch((error) => {
        if (!cancelled) {
          setExpectedPreviewError(
            error instanceof Error ? error.message : "Expected output preview failed."
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedLab]);

  useEffect(() => {
    let cancelled = false;
    const trigger = nextLoadTriggerRef.current;
    nextLoadTriggerRef.current = "initial";
    clearSyncFeedback();
    async function hydrateProgress() {
      const authToken = getAuthToken();
      const authUser = getCurrentUser();
      setPersistenceReady(!authToken);
      const searchParams = new URLSearchParams(window.location.search);
      const requestedSlug = searchParams.get("lab");
      setEntryCampaign(searchParams.get("utm_campaign") ?? "");
      setEntryContent(searchParams.get("utm_content") ?? "");
      if (requestedSlug && labs.some((lab) => lab.slug === requestedSlug)) {
        selectedSlugRef.current = requestedSlug;
        setSelectedSlug(requestedSlug);
        setIsLibraryMode(false);
      } else {
        const lastSlug = getLastCodingLab(track);
        if (lastSlug && labs.some((lab) => lab.slug === lastSlug)) {
          selectedSlugRef.current = lastSlug;
          setSelectedSlug(lastSlug);
        }
      }

      let migrated = null;
      try {
        migrated = trigger !== "manual" && authToken && authUser ? migrateGuestCodingLabStateToUser(authUser.id) : null;
      } catch {
        refreshSavedDrafts();
        setDraftsLoaded(true);
        setPersistenceReady(true);
        setSaveStatus("Device save failed — copy your draft, then retry save");
        return;
      }
      const savedDrafts = migrated?.drafts ?? getCodingLabDrafts();
      const localProgress = migrated?.progress ?? getCodingLabProgressMap();
      if (trigger !== "manual") {
        refreshSavedDrafts(savedDrafts);
        setProgressMap(localProgress);
        setDraftsLoaded(true);
        setRemoteProgress(
          Object.fromEntries(Object.entries(localProgress).map(([slug, item]) => [slug, { latestResult: item.lastResult }]))
        );
        setSaveStatus(savedDrafts[selectedSlugRef.current] ? "Device draft loaded" : "Your answer is in the editor. Save a device copy.");
      }
      if (!authToken) return;
      const current = syncGuard(authToken, selectedSlugRef.current);
      const loadFeedback = syncFeedback.begin("load", trigger, () => !cancelled && current(), trigger === "manual");
      retryLoadRef.current = () => {
        if (syncFeedback.pending || !current()) return;
        nextLoadTriggerRef.current = "manual";
        setLoadRetryEpoch((epoch) => epoch + 1);
      };
      try {
        const response = await getLearnerProgress(authToken);
        if (cancelled) return;
        if (!Array.isArray(response?.items)) throw new ApiDecodeError("Account response could not be confirmed.", 200);
        const records = response.items.filter(
          (item) => item.content_type === `coding_lab:${track}`
        );
        const remoteBySlug = new Map(records.map((record) => [record.content_id, record]));
        const nextAnswers: Record<string, string> = {};
        const nextProgress: Record<string, CodingLabProgress> = {};
        const nextRemote: Record<string, { latestResult?: unknown; answer?: string; ownerId?: string }> = {};
        const pendingSync: Array<{ slug: string; code: string; payload: LearnerDraftRequest }> = [];

        labs.forEach((lab) => {
          const localDraft = savedDrafts[lab.slug];
          const localItem = localProgress[lab.slug];
          const remote = remoteBySlug.get(lab.slug);
          const localRevision = localDraft ? Date.parse(localDraft.savedAt) || 0 : 0;
          const remoteRevision = remote?.draft_revision ?? 0;
          const localDraftWins = Boolean(localDraft && localRevision > remoteRevision);
          const remoteItem = remote ? codingProgressFromRemote(remote) : undefined;

          if (localDraftWins || (!remote && localDraft)) {
            nextAnswers[lab.slug] = localDraft?.code ?? "";
          } else if (remote) {
            nextAnswers[lab.slug] = remote.draft_answer;
          }

          const newestLocalAttempt = Date.parse(localItem?.lastAttemptedAt ?? "") || 0;
          const newestRemoteAttempt = Date.parse(remoteItem?.lastAttemptedAt ?? "") || 0;
          const newestProgress =
            newestLocalAttempt > newestRemoteAttempt ? localItem : remoteItem ?? localItem;
          if (newestProgress || localItem || remoteItem) {
            nextProgress[lab.slug] = {
              ...(newestProgress ?? localItem ?? remoteItem!),
              completed: Boolean(localItem?.completed || remoteItem?.completed),
              completedAt: remoteItem?.completedAt ?? localItem?.completedAt,
              attemptCount: Math.max(
                localItem?.attemptCount ?? 0,
                remoteItem?.attemptCount ?? 0
              ),
              lastResult: newestProgress?.lastResult ?? remoteItem?.lastResult ?? localItem?.lastResult
            };
            nextRemote[lab.slug] = {
              latestResult: nextProgress[lab.slug].lastResult,
              answer: nextProgress[lab.slug].lastResult === remote?.latest_result ? remote?.attempts[0]?.answer : undefined,
              ownerId: authUser?.id
            };
          }

          if (
            localDraft &&
            (localRevision > remoteRevision || Boolean(localItem?.completed && !remote?.completed))
          ) {
            pendingSync.push({ slug: lab.slug, code: localDraft.code, payload: {
              draft_answer: localDraft.code,
              draft_interview_answer: "",
              hints_revealed: 0,
              client_revision: Math.max(localRevision, Date.now()),
              completed: localItem?.completed || undefined
            } });
          }
        });

        reconcileAnswers(nextAnswers);
        setProgressMap(nextProgress);
        setRemoteProgress(nextRemote);
        loadFeedback.success();
        await Promise.allSettled(pendingSync.map((job) => syncAccountDraft(authToken, job.slug, job.code, job.payload, "initial")));
      } catch (error) {
        if (!cancelled) loadFeedback.failure(error);
      } finally {
        if (!cancelled) setPersistenceReady(true);
      }
    }

    void hydrateProgress();

    return () => {
      cancelled = true;
      clearSyncFeedback();
    };
  }, [authEpoch, labs, track, loadRetryEpoch]);

  useEffect(() => {
    clearStaleVisibleFeedback();
  }, [answers, authEpoch, selectedSlug, track]);

  useEffect(() => {
    restoreSavedResult();
  }, [draftsLoaded, remoteProgress, result, selectedLab]);

  useEffect(() => {
    if (!draftsLoaded || !selectedLab) return;
    try { saveLastCodingLab(track, selectedLab.slug); }
    catch {
      clearSyncFeedback();
      setSaveStatus("Device save failed — copy your draft, then retry save");
    }
  }, [draftsLoaded, selectedLab, track]);

  useEffect(() => {
    if (!draftsLoaded || !persistenceReady || !selectedLab) return;
    const currentAnswer = answers[selectedLab.slug];
    if (typeof currentAnswer !== "string") return;
    const session = draftSessionRef.current;
    if (!session?.canAutosave(selectedLab.slug, currentAnswer)) return;

    const authToken = getAuthToken();
    setSaveStatus("Saving on this device...");
    const slug = selectedLab.slug;
    const revision = Date.now();
    draftRevisionRef.current[slug] = Math.max(draftRevisionRef.current[slug] ?? 0, revision);
    const timer = window.setTimeout(() => {
      if (draftSessionRef.current !== session || !session.canAutosave(slug, currentAnswer)) return;
      const draft = saveLocalDraft(slug, currentAnswer);
      if (!draft) return;
      const authToken = getAuthToken();
      if (!authToken) {
        setSaveStatus(
          `Saved on this device at ${new Intl.DateTimeFormat(undefined, {
            hour: "numeric",
            minute: "2-digit"
          }).format(new Date(draft.savedAt))}`
        );
        return;
      }
      setSaveStatus("Saved on this device");
      void syncAccountDraft(authToken, slug, currentAnswer, {
        draft_answer: currentAnswer,
        draft_interview_answer: "",
        hints_revealed: 0,
        client_revision: revision
      }, "autosave");
    }, 500);

    return () => window.clearTimeout(timer);
  }, [answers, draftsLoaded, persistenceReady, selectedLab, track]);

  useEffect(() => {
    if (isLibraryMode || workspaceFocusNonce === 0) return;

    window.requestAnimationFrame(() => {
      workspaceRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }, [isLibraryMode, workspaceFocusNonce]);

  if (!selectedLab) {
    return (
      <main className="mx-auto min-h-screen max-w-7xl px-6 py-10 sm:px-10">
        <div className="panel rounded-[2rem] p-8 text-slate-300">
          No {formatTrackLabel(track)} labs are available yet.
        </div>
      </main>
    );
  }

  const answer = answers[selectedLab.slug] ?? selectedLab.starterCode;
  const isSqlDepartmentAverage = selectedLab.track === "sql" && selectedLab.isFree &&
    selectedLab.id === "sql-coding-012" && selectedLab.slug === "sql-coding-12-employees-earning-above-department-average";
  const isPythonIntro = isPythonIntroLab(selectedLab);
  const introRunningLabel = pythonPhase?.slug === selectedLab.slug && pythonPhase.phase === "preparing"
    ? "Preparing Python..." : "Checking your code...";
  const draftConflict = draftConflicts[selectedLab.slug];
  const activeLabQueue = filteredLabs.length > 0 ? filteredLabs : labs;
  const currentQueueIndex = activeLabQueue.findIndex((lab) => lab.slug === selectedLab.slug);
  const nextLab =
    currentQueueIndex >= 0
      ? activeLabQueue[currentQueueIndex + 1] ?? null
      : activeLabQueue[0] ?? null;
  const previousLab =
    currentQueueIndex > 0 ? activeLabQueue[currentQueueIndex - 1] ?? null : null;
  const selectedProgress = progressMap[selectedLab.slug];
  const selectedCompleted = Boolean(selectedProgress?.completed);
  const selectedStatus = getPracticeStatus(
    selectedCompleted,
    (selectedProgress?.attemptCount ?? 0) > 0 || Boolean(answers[selectedLab.slug])
  );
  const isPythonScopeEntry =
    selectedLab.slug === PYTHON_SCOPE_LAB_SLUG &&
    (entryCampaign === PYTHON_SCOPE_CAMPAIGN || entryContent === PYTHON_SCOPE_CONTENT);
  const currentUser = getCurrentUser();
  const canGoNext = Boolean(nextLab);
  const isPremiumLocked = !selectedLab.isFree && !hasPremiumAccess;
  const authIntentKey = `coding_lab:${track}:${selectedLab.slug}`;
  useAuthDraftFlush(() => {
    if (draftsLoaded && !isLibraryMode) {
      saveLocalDraft(selectedLab.slug, answer);
      const url = new URL(window.location.href);
      url.searchParams.set("lab", selectedLab.slug);
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    }
  });
  useAuthContinuation(authIntentKey, draftsLoaded && persistenceReady && !isPremiumLocked && !isRunning, (action) => {
    if (action === "submit") void submitLab();
    if (action === "run") void runSampleCheck();
  });
  const nextQuestionButtonClass = canGoNext
    ? "rounded-full bg-teal-300 px-5 py-3 text-sm font-bold text-slate-950 shadow-[0_0_28px_rgba(94,234,212,0.2)] transition hover:bg-teal-200"
    : "rounded-full border border-slate-700 px-5 py-3 text-sm font-bold text-slate-500 disabled:cursor-not-allowed";

  async function saveDraftNow(code: string = answer, slug: string = selectedLab.slug, keepConflict = false) {
    if (syncFeedback.pending && !keepConflict) return;
    draftSessionRef.current?.edit(slug, code);
    const draft = saveLocalDraft(slug, code, keepConflict);
    if (!draft) return;
    setSaveStatus("Saved on this device");
    const authToken = getAuthToken();
    if (!authToken) return;
    const revision = Date.now();
    draftRevisionRef.current[slug] = revision;
    await syncAccountDraft(authToken, slug, code, {
      draft_answer: code,
      draft_interview_answer: "",
      hints_revealed: 0,
      client_revision: revision
    }, "manual");
  }

  function editAnswer(code: string) {
    dismissSavedResult();
    invalidateLabOperation();
    setWorkspaceMessage(clearLabGradingMessage);
    if (syncFeedback.operation === "draft-save") clearSyncFeedback();
    answersRef.current = { ...answersRef.current, [selectedLab.slug]: code };
    draftSessionRef.current?.edit(selectedLab.slug, code);
    setDraftConflicts(draftSessionRef.current?.conflicts ?? {});
    setAnswers((current) => ({ ...current, [selectedLab.slug]: code }));
    setResult(null);
    setResultMode(null);
    setSaveStatus("Saving on this device...");
  }

  function useSavedDraft() {
    dismissSavedResult();
    invalidateLabOperation();
    setWorkspaceMessage(clearLabGradingMessage);
    clearSyncFeedback();
    const previous = draftSessionRef.current?.conflicts[selectedLab.slug];
    const choice = chooseSavedCodingDraft(selectedLab.slug, previous, refreshSavedDrafts);
    if (!choice) return;
    const { code } = choice;
    setAnswers((current) => {
      const next = { ...current };
      if (code === undefined) delete next[selectedLab.slug];
      else next[selectedLab.slug] = code;
      return next;
    });
    setDraftConflicts(draftSessionRef.current?.conflicts ?? {});
    setResult(null);
    setResultMode(null);
    setSaveStatus("Saved draft loaded on this device");
  }

  function getAttemptKey(slug: string, code: string): string {
    const scopeKey = `${getCurrentUser()?.id ?? "guest"}:${track}:${slug}`;
    const pending = pendingAttemptRef.current[scopeKey];
    if (pending?.answer === code) return pending.key;
    const key = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `attempt-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    pendingAttemptRef.current[scopeKey] = { answer: code, key };
    return key;
  }

  function requireLoginForValidation(action: "run" | "submit") {
    if (draftSessionRef.current?.conflicts[selectedLab.slug]) {
      setWorkspaceMessage("Choose which draft to keep before submitting or signing in.");
      return false;
    }
    const currentUser = getCurrentUser();
    const authToken = getAuthToken();
    if (currentUser && authToken) {
      return authToken;
    }

    setWorkspaceMessage(
      action === "run"
        ? "Log in or create an account to run this code."
        : "Log in or create an account to submit this answer."
    );
    saveLocalDraft(selectedLab.slug, answer);
    rememberAuthIntent(authIntentKey, action);
    setIsAuthOpen(true);
    trackEvent("signup_started", {
      source: action === "run" ? "coding_lab_run" : "coding_lab_submit",
      lab: selectedLab.slug
    });
    return false;
  }

  async function submitLab() {
    if (!selectedLab || operationRef.current) return;
    const authToken = requireLoginForValidation("submit");
    if (!authToken) {
      return;
    }
    const operation = beginLabOperation("submit");
    if (!operation) return;
    let phase: PythonCheckPhase | undefined;
    const onPhase = isPythonIntro ? (next: PythonCheckPhase) => {
      phase = next;
      if (operationVisible(operation)) setPythonPhase({ slug: selectedLab.slug, phase: next });
    } : undefined;

    try {
      showOperationResult(operation, null);
      setResultMode("full");
      const nextResult =
        selectedLab.track === "sql"
          ? await runSqlLab(selectedLab, answer)
          : selectedLab.track === "python"
            ? await runPythonLab(selectedLab, answer, selectedLab.testCases ?? [], "hidden", authToken, onPhase)
            : selectedLab.validationMode === "pyspark"
              ? await runPysparkLab(selectedLab, answer, "hidden", authToken)
          : evaluateCodeReviewLab(selectedLab, answer);
      showOperationResult(operation, nextResult);
      // Navigation invalidates visible feedback, not an explicit A submission.
      // Account changes must not write an A attempt into the new account's scope.
      if (!operationAccountCurrent(operation)) return;
      // A checker/setup failure or query error is not an executed wrong result.
      if (selectedLab.practiceGuidance && nextResult.passed === null) return;
      let attemptSaveNotice = "";
      const nextProgressMap = recordCodingLabAttempt(
        selectedLab.slug,
        selectedLab.track,
        nextResult.passed === true,
        nextResult
      );
      setProgressMap(nextProgressMap);
      if (authToken && persistenceReady) {
        const attemptKey = getAttemptKey(selectedLab.slug, answer);
        const attemptScope = `${operation.userId ?? "guest"}:${operation.track}:${selectedLab.slug}`;
        try {
          const persisted = await saveLearnerAttempt(
            authToken,
            `coding_lab:${selectedLab.track}`,
            selectedLab.slug,
            {
              idempotency_key: attemptKey,
              answer,
              passed: nextResult.passed,
              message: nextResult.message,
              result: nextResult as unknown as Record<string, unknown>,
              ai_feedback: null
            }
          );
          if (!operationAccountCurrent(operation)) return;
          setProgressMap((current) => ({
            ...current,
            [selectedLab.slug]: codingProgressFromRemote(persisted.item)
          }));
          setRemoteProgress((current) => ({
            ...current,
            [selectedLab.slug]: { latestResult: persisted.item.latest_result ?? undefined, answer, ownerId: operation.userId }
          }));
          if (pendingAttemptRef.current[attemptScope]?.key === attemptKey) delete pendingAttemptRef.current[attemptScope];
          if (selectedLab.practiceGuidance) attemptSaveNotice = "Result saved to your account. ";
        } catch {
          if (selectedLab.practiceGuidance) attemptSaveNotice = "Result shown, but it could not be saved to your account. Please retry submit. ";
          showOperationMessage(operation, "Result shown, but it could not be saved to your account. Please retry submit.");
        }
      }
      if (!operationAccountCurrent(operation)) return;
      sendUsageEvent("coding_lab_submitted", {
        metadata: {
          lab_slug: selectedLab.slug,
          track: selectedLab.track,
          passed: nextResult.passed === true,
          score: nextResult.score ?? null
        }
      });
      trackEvent("first_lab_submitted", {
        lab: selectedLab.slug,
        track: selectedLab.track,
        passed: nextResult.passed
      });
      if (nextResult.passed) {
        showOperationMessage(operation,
          selectedLab.practiceGuidance
            ? `${attemptSaveNotice}Your query matched the tested datasets. Continue when you are ready; this is practice, not proof of independent mastery.`
            : isSqlSalaryEntry(selectedLab)
              ? "Your query matched the two configured salary-ranking datasets. Use Next question when you are ready."
            : isPythonIntro
              ? "Your code matched this lab's configured example. Use Next question when you are ready."
            : nextLab
            ? "Correct. Passed full validation and edge-case checks. Use Next question when you are ready."
            : "Correct. Passed full validation and edge-case checks."
        );
        sendUsageEvent("coding_lab_completed", {
          metadata: {
            lab_slug: selectedLab.slug,
            track: selectedLab.track
          }
        });
        trackEvent("lab_completed", { lab: selectedLab.slug, track: selectedLab.track });
      } else if (nextResult.passed === false) {
        showOperationMessage(operation, `${attemptSaveNotice}Not correct yet. Review the result details, fix the answer, and submit again.`);
      }
    } catch (error) {
      const failedResult: LabRunResult = pysparkUnavailableResult(selectedLab, error) ?? {
        passed: false,
        ...(selectedLab.track === "sql" && error instanceof BrowserSqlError ? { status: error.kind } : {}),
        message: error instanceof Error ? error.message : "Code execution failed."
      };
      showOperationResult(operation, failedResult);
      if (failedResult.status === "unavailable" && operationVisible(operation)) setWorkspaceMessage(clearLabGradingMessage);
      const presentation = pythonIntroError(selectedLab, answer, phase, error);
      if (presentation && operationVisible(operation)) setPythonError({ result: failedResult, presentation });
    } finally {
      finishLabOperation(operation);
    }
  }

  async function runSampleCheck() {
    if (operationRef.current) return;
    const authToken = selectedLab.isFree ? getAuthToken() : requireLoginForValidation("run");
    if (authToken === false || isPremiumLocked) {
      return;
    }
    const operation = beginLabOperation("sample");
    if (!operation) return;
    sendUsageEvent("sample_run_started", { metadata: { content_id: selectedLab.slug, track } });
    let phase: PythonCheckPhase | undefined;
    const onPhase = isPythonIntro ? (next: PythonCheckPhase) => {
      phase = next;
      if (operationVisible(operation)) setPythonPhase({ slug: selectedLab.slug, phase: next });
    } : undefined;

    try {
      showOperationResult(operation, null);
      setResultMode("sample");

      if (selectedLab.track === "sql") {
        if (selectedLab.practiceGuidance) {
          showOperationResult(operation, await checkGuidedSqlLab(selectedLab, answer, "sample"));
          return;
        }
        if (!selectedLab.expectedSql) {
          const table = await runReadOnlySql(selectedLab.tables, answer);
          showOperationResult(operation, {
            passed: null,
            message:
              "Query ran successfully on the visible sample data, but this lab does not yet have an expected result for comparison.",
            table
          });
          return;
        }

        const validation = await validateSqlOutput(
          selectedLab.tables,
          answer,
          selectedLab.expectedSql
        );
        showOperationResult(operation, {
          passed: validation.passed,
          message: validation.passed
            ? isSqlSalaryEntry(selectedLab) ? sqlSalarySampleMessage() : "Sample check passed. Submit your answer to run hidden edge-case validation."
            : "Wrong answer on the visible sample data. Compare your output with the expected result before submitting.",
          sqlResults: [
            {
              name: "Visible sample data",
              description:
                "Run check against only the sample tables and expected output shown in this lab.",
              passed: validation.passed,
              actual: validation.actual,
              expected: validation.expected
            }
          ]
        });
        return;
      }

      if (selectedLab.track === "python") {
        if (selectedLab.serverValidation === "python" && authToken) {
          const sampleResult = await runPythonLab(selectedLab, answer, [], "sample", authToken);
          showOperationResult(operation, sampleResult);
          return;
        }

        const sampleCase = selectedLab.testCases?.[0];
        if (!sampleCase) {
          showOperationResult(operation, {
            passed: null,
            message:
              "Sample check is unavailable for this lab. Submit the answer for full validation."
          });
          return;
        }
        const sampleResult = await runPythonLab(selectedLab, answer, [sampleCase], "sample", authToken, onPhase);
        showOperationResult(operation, {
          ...sampleResult,
          message: sampleResult.passed
            ? isPythonIntro
              ? pythonIntroSampleSuccess(Boolean(authToken))
              : "Sample check passed. Submit your answer to run the full hidden edge-case validation."
            : "Wrong answer on the visible sample case. Fix the failing input/output before submitting."
        });
        return;
      }

      if (selectedLab.validationMode === "pyspark") {
        const sampleResult = await runPysparkLab(selectedLab, answer, "sample", authToken);
        showOperationResult(operation, sampleResult);
        return;
      }

      const trimmedAnswer = answer.trim();
      showOperationResult(operation, {
        passed: trimmedAnswer.length >= 80 ? null : false,
        message:
          trimmedAnswer.length >= 80
            ? "Your draft is ready for review. Submit it for the complete production-fix evaluation."
            : "Add a concrete PySpark fix before submitting. Mention the API change and production trade-off."
      });
    } catch (error) {
      const failedResult: LabRunResult = pysparkUnavailableResult(selectedLab, error) ?? {
        passed: false,
        ...(selectedLab.track === "sql" && error instanceof BrowserSqlError ? { status: error.kind } : {}),
        message: error instanceof Error ? error.message : "The query could not run.",
        table: { columns: [], rows: [] }
      };
      showOperationResult(operation, failedResult);
      if (failedResult.status === "unavailable" && operationVisible(operation)) setWorkspaceMessage(clearLabGradingMessage);
      const presentation = pythonIntroError(selectedLab, answer, phase, error);
      if (presentation && operationVisible(operation)) setPythonError({ result: failedResult, presentation });
    } finally {
      finishLabOperation(operation);
    }
  }

  async function copySchema() {
    const schema = selectedLab.tables
      .map((table) => `${table.name}(${table.columns.join(", ")})`)
      .join("\n");
    try {
      await navigator.clipboard.writeText(schema);
      setWorkspaceMessage("Schema copied.");
    } catch {
      setWorkspaceMessage("Copy was blocked. Select the schema text manually.");
    }
  }

  function switchLab(slug: string) {
    invalidateLabOperation();
    if (draftsLoaded && !isLibraryMode) saveLocalDraft(selectedLab.slug, answer);
    const url = new URL(window.location.href);
    url.searchParams.set("lab", slug);
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    clearSyncFeedback();
    selectedSlugRef.current = slug;
    setSelectedSlug(slug);
    setIsLibraryMode(false);
    setReferenceTab("task");
    setMobileReferenceOpen(false);
    setWorkspaceFocusNonce((count) => count + 1);
    setHintCount(0);
    setShowSolution(false);
    setResult(null);
    setResultMode(null);
    setWorkspaceMessage("");
    setSolutionError("");
  }

  function goToNextLab() {
    if (!nextLab) return;
    switchLab(nextLab.slug);
  }

  function returnToLibrary() {
    invalidateLabOperation();
    clearSyncFeedback();
    setIsLibraryMode(true);
    setHintCount(0);
    setShowSolution(false);
    setResult(null);
    setResultMode(null);
    setWorkspaceMessage("");
    setSolutionError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function toggleSolution() {
    if (showSolution) {
      setShowSolution(false);
      return;
    }

    setSolutionError("");
    if (selectedLab.serverValidation === "python" && !serverSolutions[selectedLab.slug]) {
      try {
        setIsLoadingSolution(true);
        const solution = await getPythonLabSolution(selectedLab.slug, getAuthToken());
        setServerSolutions((current) => ({
          ...current,
          [selectedLab.slug]: {
            solutionCode: solution.solution_code,
            explanation: solution.explanation
          }
        }));
      } catch (error) {
        setSolutionError(
          error instanceof Error ? error.message : "The model answer could not load."
        );
      } finally {
        setIsLoadingSolution(false);
      }
    }

    setShowSolution(true);
  }

  return (
    <main className="mx-auto min-h-screen max-w-[1600px] px-4 py-8 sm:px-8">
      <section className={`${isLibraryMode ? "" : "hidden"} panel rounded-[2rem] p-7`}>
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-teal-200">
          {formatTrackLabel(track)} Lab
        </p>
        <div className="mt-4 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="text-4xl font-semibold tracking-tight text-slate-50">
              Hands-on data engineering practice.
            </h1>
            <p className="mt-4 max-w-4xl text-sm leading-7 text-slate-300">
              {track === "pyspark"
                ? "Practice Spark production fixes: inspect the data, repair the code, run a concept check, then compare with the model answer."
                : "Inspect the data, write the solution, run validation checks, and explain the production lesson."}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 text-center sm:grid-cols-4">
            <Stat label="Labs" value={labs.length} />
            <Stat label="In progress" value={progressStats.attempted} />
            <Stat label="Done" value={progressStats.completed} />
            <Stat label="Free" value={labs.filter((lab) => lab.isFree).length} />
          </div>
        </div>
      </section>

      {isLibraryMode ? (
        <LabLibraryView
          labs={filteredLabs}
          allLabCount={labs.length}
          track={track}
          topics={topics}
          topic={topic}
          difficulty={difficulty}
          progressFilter={progressFilter}
          progressFilterOptions={progressFilterOptions}
          progressMap={progressMap}
          answers={answers}
          hasPremiumAccess={hasPremiumAccess}
          onTopicChange={setTopic}
          onDifficultyChange={setDifficulty}
          onProgressFilterChange={setProgressFilter}
          onSelectLab={switchLab}
        />
      ) : (
        <>

      <header className="mt-0 rounded-[2rem] border border-slate-800 bg-slate-950/45 p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-5 xl:flex-row xl:items-start">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <PracticeStatusBadge status={selectedStatus} />
              <span className="badge rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em]">{selectedLab.difficulty}</span>
              <span className="rounded-full border border-slate-700 px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] text-slate-300">{track === "sql" ? "SQLite" : formatTrackLabel(track)}</span>
              {!selectedLab.isFree ? <PremiumAccessBadge locked={isPremiumLocked} /> : null}
              {!isPremiumLocked ? selectedLab.topicTags.slice(0, 2).map((tag) => <span key={tag} className="hidden rounded-full border border-slate-700 px-3 py-1 text-xs font-semibold text-slate-400 sm:inline-flex">{tag}</span>) : null}
            </div>
            <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-50 sm:text-3xl">{selectedLab.title}</h1>
            {!isPremiumLocked ? <p className="mt-2 hidden max-w-4xl text-sm leading-6 text-slate-300 sm:block">{selectedLab.studentTask}</p> : null}
          </div>
          <div className="flex w-full shrink-0 flex-col gap-2 xl:w-80">
            <label>
              <span className="mb-2 hidden text-xs font-semibold uppercase tracking-[0.18em] text-slate-500 sm:block">Choose question</span>
              <select value={selectedLab.slug} onChange={(event) => switchLab(event.target.value)} className="w-full rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm font-semibold text-slate-100 outline-none focus:border-teal-300/50">
                {labs.map((lab) => <option key={lab.slug} value={lab.slug}>{lab.isFree ? "" : "🔒 "}{lab.title}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => previousLab && switchLab(previousLab.slug)} disabled={!previousLab} className="rounded-full border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-200 disabled:cursor-not-allowed disabled:text-slate-600">← Previous</button>
              <button type="button" onClick={() => nextLab && switchLab(nextLab.slug)} disabled={!nextLab} className="rounded-full border border-teal-300/30 px-4 py-2 text-sm font-semibold text-teal-100 disabled:cursor-not-allowed disabled:border-slate-700 disabled:text-slate-600">Next →</button>
            </div>
            <button type="button" onClick={returnToLibrary} className="hidden self-start text-xs font-semibold text-slate-400 underline decoration-slate-700 underline-offset-4 hover:text-teal-100 sm:block">Back to all questions</button>
          </div>
        </div>
      </header>

      {isPythonScopeEntry ? <PythonScopeLaunchGuide /> : null}

      {isPremiumLocked ? (
        <div className="mt-5">
          <PremiumLockedPreview
            title={selectedLab.title}
            category={`${formatTrackLabel(track)} Lab`}
            accessUnavailable={premiumStatus === "unavailable"}
            onPrevious={() => previousLab && switchLab(previousLab.slug)}
            onNext={() => nextLab && switchLab(nextLab.slug)}
            hasPrevious={Boolean(previousLab)}
            hasNext={Boolean(nextLab)}
          />
        </div>
      ) : (
        <>
      {mobileReferenceOpen ? <button type="button" aria-label="Close reference" onClick={() => setMobileReferenceOpen(false)} className="fixed inset-0 z-40 bg-slate-950/80 backdrop-blur-sm md:hidden" /> : null}

      <section
        ref={workspaceRef}
        className="mt-5 scroll-mt-28 grid min-w-0 gap-5 md:grid-cols-[minmax(300px,0.85fr)_minmax(0,1.4fr)] md:items-start"
      >
        <aside className={`${mobileReferenceOpen ? "fixed inset-x-3 bottom-3 top-16 z-50 flex" : "hidden"} min-w-0 flex-col overflow-hidden rounded-[2rem] border border-slate-800 bg-slate-950 shadow-2xl md:sticky md:top-24 md:flex md:max-h-[calc(100vh-7rem)]`}>
          <div className="flex items-center justify-between border-b border-slate-800 px-4 py-4">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-200">Reference</p>
            <button type="button" onClick={() => setMobileReferenceOpen(false)} className="rounded-full border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-300 md:hidden">Close</button>
          </div>
          <div className="grid grid-cols-3 gap-1 border-b border-slate-800 p-2" role="tablist" aria-label="Lab reference">
            {(["task", "data", "help"] as const).map((tab) => {
              const label = tab === "data" ? referenceLabels.tab : tab === "task" ? "Task" : "Help";
              return <button key={tab} type="button" role="tab" aria-selected={referenceTab === tab} onClick={() => setReferenceTab(tab)} className={`rounded-xl px-3 py-2.5 text-xs font-semibold transition ${referenceTab === tab ? "bg-teal-300 text-slate-950" : "text-slate-400 hover:bg-slate-900 hover:text-slate-100"}`}>{label}</button>;
            })}
          </div>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
            {referenceTab === "task" ? <>
              <div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Business context</p><p className="mt-2 text-sm leading-6 text-slate-300">{selectedLab.businessContext}</p></div>
              <div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Problem</p><p className="mt-2 text-sm leading-6 text-slate-200">{selectedLab.problemStatement}</p></div>
              <div className="rounded-2xl border border-amber-300/20 bg-amber-300/10 p-4"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-100">Your task</p><p className="mt-2 text-sm font-semibold leading-6 text-amber-50">{selectedLab.slug === "sql-coding-04-latest-order-per-customer" ? SQL_LATEST_ORDER_TASK : isSqlDepartmentAverage ? SQL_DEPARTMENT_AVERAGE_TASK : selectedLab.studentTask}</p></div>
              {selectedLab.expectedOutcome ? <div className="rounded-2xl border border-teal-300/20 bg-teal-300/10 p-4"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-teal-100">Outcome contract</p><p className="mt-2 whitespace-pre-line text-sm leading-6 text-teal-50">{selectedLab.expectedOutcome}</p></div> : null}
              {selectedLab.practiceGuidance ? <details className="rounded-2xl border border-slate-800 p-4"><summary className="cursor-pointer text-sm font-semibold text-teal-100">SQL & output details</summary><ul className="mt-3 space-y-3 text-sm leading-6 text-slate-300">{selectedLab.practiceGuidance.contract.map((item) => <li key={item}>{item}</li>)}</ul></details> : null}
            </> : null}

            {referenceTab === "data" ? <>
              <section>
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal-200">{referenceLabels.sourceTitle}</p>
                <p className="mt-2 text-xs leading-5 text-slate-500">{referenceLabels.sourceDescription}</p>
                <div className="mt-4 space-y-4">
                  {selectedLab.tables.map((table) => <TablePreview key={table.name} table={table} showAllRows={Boolean(selectedLab.practiceGuidance)} />)}
                  {selectedLab.track === "python" && selectedLab.testCases?.length ? selectedLab.testCases.map((testCase, index) => <div key={`${testCase.name}-${index}`} className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4"><p className="text-xs font-semibold text-slate-500">Example {index + 1}</p><pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words text-xs leading-5 text-slate-100"><code>{formatPythonCall(selectedLab.functionName, testCase.args)}</code></pre></div>) : null}
                  {!selectedLab.tables.length && !(selectedLab.track === "python" && selectedLab.testCases?.length) ? <p className="rounded-2xl border border-slate-800 p-4 text-sm text-slate-400">Use the starter code and task contract as the input for this review question.</p> : null}
                </div>
              </section>
              <section className="border-t border-slate-800 pt-5">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-200">{referenceLabels.targetTitle}</p>
                <p className="mt-2 text-xs leading-5 text-slate-500">{referenceLabels.targetDescription}</p>
                <div className="mt-4 space-y-4">
                  {selectedLab.expectedOutputTable ? <MiniResultTable title="Expected output on sample data" table={selectedLab.expectedOutputTable} /> : null}
                  {expectedPreview ? <MiniResultTable title="Expected output on sample data" table={expectedPreview} /> : null}
                  {selectedLab.track === "python" && selectedLab.testCases?.length ? selectedLab.testCases.map((testCase, index) => <div key={`${testCase.name}-${index}`} className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4"><p className="text-xs font-semibold text-slate-500">Example {index + 1}</p><pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words text-xs leading-5 text-teal-100"><code>{formatPythonValue(testCase.expected)}</code></pre></div>) : null}
                  {selectedLab.track !== "python" && selectedLab.expectedOutcome ? <p className="rounded-2xl border border-slate-800 p-4 whitespace-pre-line text-sm leading-6 text-slate-300">{selectedLab.expectedOutcome}</p> : null}
                  {expectedPreviewError ? <p className="text-xs leading-5 text-amber-100">Expected output preview is unavailable: {expectedPreviewError}</p> : null}
                </div>
              </section>
            </> : null}

            {referenceTab === "help" ? <>
              {selectedLab.practiceGuidance ? <details className="rounded-2xl border border-slate-800 p-4"><summary className="cursor-pointer text-sm font-semibold text-teal-100">What checking and saved results mean</summary><ul className="mt-3 space-y-3 text-sm leading-6 text-slate-300">{selectedLab.practiceGuidance.assessment.map((item) => <li key={item}>{item}</li>)}</ul></details> : null}
              {selectedLab.tables.length ? <div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Table schema</p><div className="mt-3"><TableSchemaReference tables={selectedLab.tables} /></div></div> : null}
              <div><div className="flex items-center justify-between gap-3"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Hints</p><button type="button" onClick={() => setHintCount((count) => Math.min(count + 1, selectedLab.hints.length))} className="rounded-full border border-teal-300/30 px-3 py-2 text-xs font-semibold text-teal-100">Get hint</button></div><div className="mt-3 space-y-3">{selectedLab.hints.slice(0, hintCount).map((hint, index) => <div key={hint} className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4"><p className="text-xs font-semibold text-teal-200">Hint {index + 1}</p><p className="mt-2 text-sm leading-6 text-slate-300">{hint}</p></div>)}{hintCount === 0 ? <p className="text-sm leading-6 text-slate-400">Try once, then reveal one hint at a time.</p> : null}</div></div>
              <div className="border-t border-slate-800 pt-5"><button type="button" onClick={toggleSolution} disabled={isLoadingSolution} className="w-full rounded-full bg-amber-300 px-5 py-3 text-sm font-bold text-slate-950">{showSolution ? "Hide model answer" : isLoadingSolution ? "Loading solution..." : "Reveal model answer"}</button>{solutionError ? <p className="mt-3 text-sm leading-6 text-amber-100">{solutionError}</p> : null}{showSolution ? <div className="mt-4 space-y-4"><pre className="max-h-[420px] overflow-auto rounded-2xl border border-slate-800 bg-slate-950/70 p-4 text-xs leading-6 text-teal-50"><code>{selectedLab.serverValidation === "python" ? serverSolutions[selectedLab.slug]?.solutionCode ?? "Model answer is loading." : selectedLab.solutionCode}</code></pre><p className="text-sm leading-6 text-slate-300">{selectedLab.serverValidation === "python" ? serverSolutions[selectedLab.slug]?.explanation ?? selectedLab.explanation : selectedLab.explanation}</p>{selectedLab.practiceGuidance ? <details className="rounded-2xl border border-slate-800 p-4"><summary className="cursor-pointer text-sm font-semibold text-teal-100">Equivalent approach</summary><pre className="mt-3 overflow-x-auto whitespace-pre-wrap break-words text-xs leading-6 text-teal-50"><code>{selectedLab.practiceGuidance.alternativeSql}</code></pre><p className="mt-3 text-sm text-slate-300">A result-equivalent query is accepted; no function name is required.</p></details> : null}{selectedLab.commonMistakes?.length ? <div className="rounded-2xl border border-amber-300/20 bg-amber-300/10 p-4"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-100">Common mistakes</p><ul className="mt-3 space-y-2 text-sm leading-6 text-amber-50">{selectedLab.commonMistakes.map((mistake) => <li key={mistake}>{mistake}</li>)}</ul></div> : null}</div> : null}</div>
            </> : null}
          </div>
        </aside>

        <section className="min-w-0 space-y-5">
          <div className="panel rounded-[2rem] p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-200">
                  Fix workspace
                </p>
                <p className="mt-2 text-sm text-slate-400">
                  {selectedLab.slug === "sql-coding-04-latest-order-per-customer"
                    ? SQL_LATEST_ORDER_TASK
                    : isSqlDepartmentAverage
                    ? SQL_DEPARTMENT_AVERAGE_TASK
                    : isSqlSalaryEntry(selectedLab)
                    ? selectedLab.studentTask
                    : isPythonIntro
                    ? "Define reverse_a_string and return the expected output for the example below."
                    : track === "sql"
                    ? "Write a read-only query that returns the expected result."
                    : track === "python"
                      ? `Define the function ${selectedLab.functionName ?? ""} and pass the sample plus edge-case checks.`
                      : "Fix the PySpark code or write the production-safe approach. Your answer is checked for concepts, APIs, and trade-offs."}
                </p>
              </div>
              <button type="button" onClick={() => setMobileReferenceOpen(true)} className="rounded-full border border-teal-300/35 px-4 py-2 text-sm font-semibold text-teal-100 md:hidden">Open task & {referenceLabels.tab.toLowerCase()}</button>
            </div>
            {workspaceMessage && visibleFeedbackMatches() ? (
              <p className="mt-3 text-sm font-semibold text-teal-100">{workspaceMessage}</p>
            ) : null}
            {draftConflict ? (
              <section aria-label="Draft conflict" role="status" className="mt-4 rounded-2xl border border-amber-300/40 bg-amber-300/10 p-4 text-sm text-amber-50">
                <h2 className="font-bold">Another saved draft is available</h2>
                <p className="mt-2 leading-6">Your edits are still in the editor. Choose which version to keep before saving or submitting.</p>
                <p className="mt-2 leading-6">{draftConflict.recoverySaved
                  ? "Both versions are kept in this tab if you reload."
                  : "Reload recovery is unavailable. Copy your edits before leaving this tab."}</p>
                <details className="mt-3">
                  <summary className="cursor-pointer font-semibold">View saved draft</summary>
                  <pre className="mt-3 max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-950 p-3 font-mono text-xs leading-6 text-slate-100">{draftConflict.savedCode ?? "No saved draft. Choosing this version restores the starter code."}</pre>
                </details>
                <div className="mt-4 flex flex-wrap gap-3">
                  <button type="button" onClick={() => void saveDraftNow(answer, selectedLab.slug, true)} className="rounded-full bg-amber-300 px-4 py-3 font-bold text-slate-950">Keep my draft</button>
                  <button type="button" onClick={useSavedDraft} className="rounded-full border border-amber-200/50 px-4 py-3 font-semibold text-amber-50">Use saved draft</button>
                </div>
              </section>
            ) : null}
            {track === "sql" ? <section aria-label="SQL engine and syntax" className="mt-5 rounded-2xl border border-teal-300/25 bg-teal-300/5 p-4">
              <p className="text-sm font-bold text-teal-100">SQLite</p>
              <p className="mt-2 text-sm leading-6 text-slate-300">This workspace runs SQLite in your browser. Use a read-only SELECT or WITH query.</p>
              <details ref={sqlHelpRef} className="mt-3">
                <summary ref={sqlHelpSummaryRef} className="cursor-pointer rounded-lg py-2 text-sm font-semibold text-teal-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]">SQL syntax help</summary>
                <div className="mt-2 space-y-3 text-sm leading-6 text-slate-300">
                  <p>For a row limit, use <code>LIMIT</code>, not SQL Server&apos;s <code>TOP</code>. Some PostgreSQL, MySQL and SQL Server functions use different syntax here.</p>
                  <p>For a year-month key, SQLite supports <code className="break-words">strftime(&apos;%Y-%m&apos;, date_column)</code>.</p>
                  <p>Use the tables shown in Data; database installation is not required.</p>
                </div>
              </details>
            </section> : null}
            <textarea
              aria-label="Your code"
              value={answer}
              onChange={(event) => editAnswer(event.target.value)}
              onKeyDown={(event) => handleTextareaTabKeyDown(event, editAnswer)}
              spellCheck={false}
              className="mt-5 min-h-[360px] w-full resize-y rounded-3xl border border-slate-700 bg-slate-950/80 p-5 font-mono text-sm leading-7 text-teal-50 outline-none transition focus:border-teal-300/70"
            />
            <CodingSyncStatus localStatus={saveStatus} details={syncDetails} conflict={Boolean(draftConflict)}
              onRetryLoad={() => retryLoadRef.current?.()}
              onRetrySave={() => retryDraftRef.current?.()}
              onRetryLocal={() => void saveDraftNow()}
              onSignIn={() => { saveLocalDraft(selectedLab.slug, answer); setIsAuthOpen(true); }} />
            {isPythonIntro ? <p className="mt-3 text-sm leading-6 text-slate-300">
              Run sample tests the code in your editor against the visible example.
              {isPythonIntroStarter(selectedLab, answer) ? " The starter is unfinished—replace the placeholder with your solution." : ""}
            </p> : null}
            <div className="mt-5 rounded-3xl border border-slate-800 bg-slate-950/35 p-4">
              <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">
                    Validation flow
                  </p>
                  <p className="mt-2 text-sm leading-6 text-slate-300">
                    {isSqlSalaryEntry(selectedLab)
                      ? "Run sample checks the visible example without an account. Submit checks that example and one additional configured salary-ranking dataset and requires an account. These are finite checks, not proof that every edge case has been tested."
                      : isPythonIntro
                      ? `This lab has one configured example. Run sample checks it without an account. Submit checks the same example and completes the question only when it passes. ${currentUser ? "Submit your answer to record your progress." : "Sign in to submit and record your progress."} Passing one example does not establish general correctness.`
                      : "Run checks the visible sample only. Submit runs full validation and completes the question only when every case passes."}
                  </p>
                </div>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => void saveDraftNow()}
                    disabled={Boolean(draftConflict) || syncDetails?.outcome === "pending"}
                    className="rounded-full border border-slate-700 px-4 py-3 text-sm font-semibold text-slate-300 transition hover:border-teal-300/40 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Save draft
                  </button>
                  <button
                    type="button"
                    onClick={() => { setReferenceTab("help"); setMobileReferenceOpen(true); }}
                    className="rounded-full border border-slate-700 px-4 py-3 text-sm font-semibold text-slate-300 transition hover:border-amber-300/40 md:hidden"
                  >
                    Hints & answer
                  </button>
                  {track === "sql" ? (
                    <button
                      type="button"
                      onClick={copySchema}
                      className="rounded-full border border-slate-700 px-4 py-3 text-sm font-semibold text-slate-300 transition hover:border-teal-300/40"
                    >
                      Copy schema
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={runSampleCheck}
                    disabled={isRunning}
                    className={`rounded-full border border-amber-300/35 px-6 py-3 text-sm font-bold text-amber-100 transition hover:bg-amber-300/10 disabled:cursor-wait disabled:opacity-70 ${isPythonIntro ? "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-2)]" : ""}`}
                  >
                    {runningAction === "sample" ? isPythonIntro ? introRunningLabel : "Running sample..." : "Run sample"}
                  </button>
                  <button
                    type="button"
                    onClick={submitLab}
                    disabled={isRunning || Boolean(draftConflict)}
                    className="rounded-full bg-amber-300 px-7 py-3 text-sm font-bold text-slate-950 transition hover:bg-amber-200 disabled:cursor-wait disabled:opacity-70"
                  >
                    {runningAction === "submit" ? isPythonIntro ? introRunningLabel : "Submitting..." : "Submit for completion"}
                  </button>
                  <button
                    type="button"
                    onClick={() => previousLab && switchLab(previousLab.slug)}
                    disabled={!previousLab}
                    className="rounded-full border border-slate-700 px-5 py-3 text-sm font-bold text-slate-200 transition hover:border-teal-300/40 disabled:cursor-not-allowed disabled:text-slate-600"
                  >
                    ← Previous
                  </button>
                  <button
                    type="button"
	                    onClick={goToNextLab}
	                    disabled={!canGoNext}
	                    className={nextQuestionButtonClass}
	                  >
	                    Next question →
                  </button>
                </div>
              </div>
            </div>
          </div>

          {result && visibleResultOwnerRef.current && visibleFeedbackMatches() ? <ResultPanel result={result} mode={resultMode} pythonIntro={isPythonIntro}
            pythonError={pythonError?.result === result ? pythonError.presentation : undefined}
            onSqlHelp={track === "sql" ? () => {
              if (sqlHelpRef.current) sqlHelpRef.current.open = true;
              sqlHelpSummaryRef.current?.focus();
              sqlHelpRef.current?.scrollIntoView({ block: "nearest" });
            } : undefined} /> : null}
          {selectedLab.practiceGuidance && result?.passed === true ? <details className="panel rounded-3xl p-5"><summary className="cursor-pointer font-semibold text-teal-100">Try a new example (ungraded)</summary><div className="mt-4 space-y-3 text-sm leading-6 text-slate-300"><p>{selectedLab.practiceGuidance.nextTransfer.when}</p><p>{selectedLab.practiceGuidance.nextTransfer.instructions}</p><p>{selectedLab.practiceGuidance.nextTransfer.deliverable}</p><p>{selectedLab.practiceGuidance.nextTransfer.assessment}</p></div></details> : null}
          {isPythonScopeEntry && result?.passed === true ? (
            <PythonScopeNextStep
              hasFullPass={resultMode === "full" || selectedCompleted}
              isAuthenticated={Boolean(currentUser)}
              hasPremiumAccess={hasPremiumAccess}
              onSubmit={() => void submitLab()}
              onNext={goToNextLab}
            />
          ) : null}
        </section>

      </section>
        </>
      )}
        </>
      )}
      <AuthDialog isOpen={isAuthOpen} onClose={() => setIsAuthOpen(false)} />
    </main>
  );
}

function LabLibraryView({
  labs,
  allLabCount,
  track,
  topics,
  topic,
  difficulty,
  progressFilter,
  progressFilterOptions,
  progressMap,
  answers,
  hasPremiumAccess,
  onTopicChange,
  onDifficultyChange,
  onProgressFilterChange,
  onSelectLab
}: {
  labs: CodingLab[];
  allLabCount: number;
  track: CodingLabTrack;
  topics: string[];
  topic: string;
  difficulty: string;
  progressFilter: ProgressFilter;
  progressFilterOptions: Array<{ label: ProgressFilter; count: number }>;
  progressMap: Record<string, CodingLabProgress>;
  answers: Record<string, string>;
  hasPremiumAccess: boolean;
  onTopicChange: (topic: string) => void;
  onDifficultyChange: (difficulty: string) => void;
  onProgressFilterChange: (filter: ProgressFilter) => void;
  onSelectLab: (slug: string) => void;
}) {
  return (
    <section className="mt-6 space-y-6">
      <div className="panel rounded-[2rem] p-6">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-amber-200">
              Choose a question first
            </p>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight text-slate-50">
              Start with the card that matches today&apos;s practice goal.
            </h2>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
              Open any {formatTrackLabel(track)} question from the library. Once you choose one,
              the question navigator stays on the left so moving to the next lab is quick.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {progressFilterOptions.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => onProgressFilterChange(item.label)}
                className={`rounded-3xl border px-4 py-4 text-left transition ${
                  progressFilter === item.label
                    ? "border-amber-300/70 bg-amber-300/15 text-amber-50"
                    : "border-slate-800 bg-slate-950/35 text-slate-300 hover:border-amber-300/30"
                }`}
              >
                <span className="text-xs font-semibold uppercase tracking-[0.16em]">
                  {item.label}
                </span>
                <span className="mt-2 block text-2xl font-bold">{item.count}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="mt-6 grid gap-3 lg:grid-cols-[minmax(0,1fr)_260px]">
          <div className="flex flex-wrap gap-2">
            {["All", "beginner", "intermediate", "advanced"].map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => onDifficultyChange(item)}
                className={`rounded-full px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] ${
                  difficulty === item
                    ? "bg-teal-300 text-slate-950"
                    : "border border-slate-700 bg-slate-950/40 text-slate-300 hover:border-teal-300/40"
                }`}
              >
                {item}
              </button>
            ))}
          </div>
          <select
            value={topic}
            onChange={(event) => onTopicChange(event.target.value)}
            className="w-full rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100"
          >
            {topics.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {labs.length > 0 ? (
          labs.map((lab) => (
            <LabLibraryCard
              key={lab.slug}
              lab={lab}
              progress={progressMap[lab.slug]}
              hasDraft={Boolean(answers[lab.slug])}
              isLocked={!lab.isFree && !hasPremiumAccess}
              onSelect={() => onSelectLab(lab.slug)}
            />
          ))
        ) : (
          <div className="panel rounded-[2rem] p-8 sm:col-span-2 xl:col-span-3">
            <p className="text-lg font-semibold text-slate-100">No matching questions found.</p>
            <p className="mt-2 text-sm leading-6 text-slate-400">
              Try changing the difficulty, topic, or progress filter. There are {allLabCount} total
              questions in this lab.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}

function LabLibraryCard({
  lab,
  progress,
  hasDraft,
  isLocked,
  onSelect
}: {
  lab: CodingLab;
  progress?: CodingLabProgress;
  hasDraft: boolean;
  isLocked: boolean;
  onSelect: () => void;
}) {
  const isCompleted = Boolean(progress?.completed);
  const isAttempted = (progress?.attemptCount ?? 0) > 0;
  const status = getPracticeStatus(isCompleted, isAttempted || hasDraft);
  const cardClass = isCompleted
    ? "group flex min-h-[280px] flex-col rounded-[2rem] border border-teal-300/55 bg-teal-300/10 p-5 text-left shadow-[0_0_0_1px_rgba(94,234,212,0.12),0_22px_80px_rgba(20,184,166,0.12)] transition hover:-translate-y-1 hover:border-teal-200/70 hover:bg-teal-300/15"
    : isAttempted
      ? "group flex min-h-[280px] flex-col rounded-[2rem] border border-amber-300/55 bg-amber-300/10 p-5 text-left shadow-[0_0_0_1px_rgba(251,191,36,0.1),0_22px_80px_rgba(245,158,11,0.1)] transition hover:-translate-y-1 hover:border-amber-200/70 hover:bg-amber-300/15"
      : "group flex min-h-[280px] flex-col rounded-[2rem] border border-slate-800 bg-slate-950/45 p-5 text-left transition hover:-translate-y-1 hover:border-amber-300/50 hover:bg-slate-950/70";

  return (
    <button
      type="button"
      onClick={onSelect}
      className={cardClass}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="rounded-full border border-slate-700 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
          {lab.section}
        </span>
        <div className="flex items-center gap-2">
          {!lab.isFree ? <PremiumAccessBadge locked={isLocked} compact /> : null}
          {!isLocked ? <PracticeStatusBadge status={status} /> : null}
        </div>
      </div>
      <h3 className="mt-5 text-xl font-semibold leading-7 text-slate-50">{lab.title}</h3>
      {!isLocked ? <p className="mt-3 line-clamp-4 text-sm leading-6 text-slate-400">
        {lab.problemStatement}
      </p> : null}
      {!isLocked ? <div className="mt-4 flex flex-wrap gap-2">
        <span className="rounded-full border border-slate-700 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
          {lab.difficulty}
        </span>
        <span className="rounded-full border border-slate-700 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
          {lab.estimatedMinutes} min
        </span>
        {lab.topicTags.slice(0, 2).map((tag) => (
          <span
            key={tag}
            className="rounded-full border border-slate-700 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400"
          >
            {tag}
          </span>
        ))}
      </div> : null}
      <div className="mt-auto pt-6">
        <span
          className={`inline-flex rounded-full px-5 py-3 text-sm font-bold text-slate-950 transition ${
            isCompleted
              ? "bg-teal-300 group-hover:bg-teal-200"
              : "bg-amber-300 group-hover:bg-amber-200"
          }`}
        >
          {isLocked ? "View Premium access" : isCompleted ? "Review completed lab" : "Start this lab"}
        </span>
      </div>
    </button>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-3xl border border-slate-700/70 bg-slate-950/30 px-5 py-4">
      <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">{label}</p>
      <p className="mt-2 text-xl font-semibold text-slate-50">{value}</p>
    </div>
  );
}

function PythonScopeLaunchGuide() {
  return (
    <section
      aria-label="Python video practice path"
      className="mt-5 rounded-[2rem] border border-teal-300/30 bg-gradient-to-br from-teal-300/15 via-slate-950/80 to-amber-300/10 p-5 sm:p-6"
    >
      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-200">
        From How Much Python Do Data Engineers Actually Need?
      </p>
      <div className="mt-3 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-50">
            Prove one practical Python skill in about 12 minutes.
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300">
            This exercise is free. Fix a replayed-webhook deduplication problem, test the visible
            case, then sign in free only when you want hidden edge-case validation and saved progress.
          </p>
        </div>
        <div className="grid gap-2 text-xs font-semibold text-slate-200 sm:grid-cols-3 lg:w-[34rem]">
          <span className="rounded-2xl border border-slate-700 bg-slate-950/50 px-4 py-3">
            1. Write the function
          </span>
          <span className="rounded-2xl border border-slate-700 bg-slate-950/50 px-4 py-3">
            2. Run the visible test
          </span>
          <span className="rounded-2xl border border-slate-700 bg-slate-950/50 px-4 py-3">
            3. Validate edge cases
          </span>
        </div>
      </div>
    </section>
  );
}

function PythonScopeNextStep({
  hasFullPass,
  isAuthenticated,
  hasPremiumAccess,
  onSubmit,
  onNext
}: {
  hasFullPass: boolean;
  isAuthenticated: boolean;
  hasPremiumAccess: boolean;
  onSubmit: () => void;
  onNext: () => void;
}) {
  if (!hasFullPass) {
    return (
      <section className="rounded-[2rem] border border-teal-300/35 bg-teal-300/10 p-5 sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-200">
          Visible test passed
        </p>
        <h2 className="mt-3 text-xl font-semibold text-slate-50">
          Now prove it against hidden replay and missing-ID cases.
        </h2>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300">
          {isAuthenticated
            ? "Submit for full validation. Your result and progress will be saved to your account."
            : "Create a free passwordless account to run the hidden checks. Your current code stays in the workspace, and no payment is required."}
        </p>
        <button
          type="button"
          onClick={onSubmit}
          className="mt-5 inline-flex rounded-full bg-teal-300 px-6 py-3 text-sm font-bold text-slate-950 transition hover:bg-teal-200"
        >
          {isAuthenticated ? "Run full validation" : "Run hidden checks free"}
        </button>
      </section>
    );
  }

  return (
    <section className="rounded-[2rem] border border-amber-300/30 bg-amber-300/10 p-5 sm:p-6">
      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-amber-200">
        Full validation passed
      </p>
      <h2 className="mt-3 text-xl font-semibold text-slate-50">
        You handled idempotent event deduplication. Continue with the production Python path.
      </h2>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300">
        The next practices build toward required-field quarantine, latest-record selection, snapshot
        reconciliation, sessionization and CDC handling. Continue free, or review Premium when you
        want the complete advanced path.
      </p>
      <div className="mt-5 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={onNext}
          className="rounded-full border border-teal-300/35 px-6 py-3 text-sm font-bold text-teal-100 transition hover:bg-teal-300/10"
        >
          Continue to the next practice
        </button>
        {!hasPremiumAccess ? (
          <TrackedLink
            href={PYTHON_SCOPE_PRICING_HREF}
            event="premium_unlock_clicked"
            eventPayload={{
              source: "python_scope_completion",
              lab: PYTHON_SCOPE_LAB_SLUG,
              campaign: PYTHON_SCOPE_CAMPAIGN
            }}
            className="rounded-full bg-amber-300 px-6 py-3 text-sm font-bold text-slate-950 transition hover:bg-amber-200"
          >
            See Premium — Rs 199/month or Rs 999/year
          </TrackedLink>
        ) : null}
      </div>
    </section>
  );
}

function TableSchemaReference({ tables }: { tables: CodingLabTable[] }) {
  return (
    <div className="space-y-3">
      {tables.map((table) => (
        <div
          key={table.name}
          className="rounded-2xl border border-slate-800 bg-slate-950/45 p-3"
        >
          <p className="font-mono text-xs font-semibold text-slate-100">{table.name}</p>
          <p className="mt-2 break-words font-mono text-xs leading-5 text-slate-400">
            {table.columns.join(" · ")}
          </p>
        </div>
      ))}
    </div>
  );
}

function TablePreview({ table, showAllRows = false }: { table: CodingLabTable; showAllRows?: boolean }) {
  return (
    <div className="w-full min-w-0 overflow-hidden rounded-3xl border border-slate-800 bg-slate-950/40">
      <div className="border-b border-slate-800 px-4 py-3">
        <p className="font-mono text-sm font-semibold text-teal-100">{table.name}</p>
      </div>
      <div className="w-full overflow-x-auto">
        <table className="min-w-full table-auto text-left text-sm">
          <thead className="bg-slate-950/70 text-slate-400">
            <tr>
              {table.columns.map((column) => (
                <th
                  key={column}
                  className="min-w-32 whitespace-nowrap px-5 py-4 align-top font-semibold"
                  style={{ whiteSpace: "nowrap" }}
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800 text-slate-200">
            {table.rows.slice(0, showAllRows ? table.rows.length : 7).map((row, rowIndex) => (
              <tr key={`${table.name}-${rowIndex}`}>
                {table.columns.map((column, columnIndex) => (
                  <td
                    key={column}
                    className="min-w-32 whitespace-nowrap px-5 py-4 align-top font-mono"
                    style={{ whiteSpace: "nowrap" }}
                  >
                    {String(row[columnIndex] ?? "NULL")}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ResultPanel({ result, mode, pythonIntro, pythonError, onSqlHelp }: { result: LabRunResult; mode: ResultMode; pythonIntro?: boolean; pythonError?: PythonIntroError; onSqlHelp?: () => void }) {
  const tone =
    result.passed === true
      ? "border-teal-300/25 bg-teal-300/10 text-teal-50"
      : result.passed === false
        ? "border-amber-300/30 bg-amber-300/10 text-amber-50"
        : "border-amber-300/25 bg-amber-300/10 text-amber-50";

  return (
    <div className={`rounded-[2rem] border p-6 ${tone}`}>
      <p className={`${pythonIntro ? "text-sm" : "text-xs"} font-semibold uppercase tracking-[0.22em]`}>
        {pythonIntro && pythonError
          ? pythonError.heading
          : result.status === "unavailable"
          ? "Checking unavailable"
          : result.status === "query_error"
            ? "SQL needs a correction"
            : result.passed === true
          ? mode === "sample"
            ? "Visible sample passed"
            : mode === "full"
              ? pythonIntro ? "Configured example passed" : "Full validation passed"
              : "Correct answer"
          : result.passed === false
            ? mode === "sample"
              ? "Visible sample needs work"
              : mode === "full"
                ? "Full validation needs work"
                : "Wrong answer"
            : "Result"}
      </p>
      {typeof result.score === "number" ? (
        <p className="mt-3 text-3xl font-semibold tracking-tight">{result.score}/100</p>
      ) : null}
      <p className={`mt-3 text-sm leading-6 ${pythonIntro ? "break-words" : ""}`}>{pythonIntro && pythonError ? pythonError.message : pythonIntro && mode === "full" && result.passed ? "Your code passed this lab's configured example." : result.message}</p>
      {result.status === "query_error" && onSqlHelp ? <button type="button" onClick={onSqlHelp} className="mt-3 rounded-full border border-amber-200/50 px-4 py-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-2)]">Open SQL syntax help</button> : null}
      {pythonIntro && pythonError?.technicalDetail ? <details className="mt-3 rounded-2xl border border-slate-700 px-3">
        <summary className="cursor-pointer py-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-2)]">Technical details</summary>
        <pre className="mb-3 max-h-60 overflow-auto whitespace-pre-wrap break-words text-sm leading-6">{pythonError.technicalDetail}</pre>
      </details> : null}
      {result.table && !(pythonIntro && pythonError) ? (
        <div className="mt-5 overflow-x-auto rounded-3xl border border-slate-800 bg-slate-950/70">
          <table className="min-w-full text-left text-xs text-slate-200">
            <thead>
              <tr>
                {result.table.columns.map((column) => (
                  <th key={column} className="px-4 py-3 font-semibold text-slate-400">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {result.table.rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((cell, cellIndex) => (
                    <td key={`${rowIndex}-${cellIndex}`} className="px-4 py-3 font-mono">
                      {String(cell ?? "NULL")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {result.sqlResults ? (
        <div className="mt-5 space-y-3">
          {result.sqlResults.map((test) => (
            <div
              key={test.name}
              className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-slate-100">{test.name}</p>
                  <p className="mt-1 text-xs leading-5 text-slate-400">{test.description}</p>
                </div>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-bold ${
                    test.passed ? "bg-teal-300 text-slate-950" : "bg-amber-300 text-slate-950"
                  }`}
                >
                  {test.passed ? "pass" : "fail"}
                </span>
              </div>
              <div className={`mt-4 grid gap-3 ${test.passed ? "" : "lg:grid-cols-2"}`}>
                <MiniResultTable title="Your output" table={test.actual} />
                {!test.passed ? (
                  <MiniResultTable title="Expected output" table={test.expected} />
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}
      {result.pythonResults ? (
        <div className="mt-5 space-y-3">
          {result.pythonResults.map((test) => (
            <div key={test.name} className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
              <div className="flex items-center justify-between gap-4">
                <p className="text-sm font-semibold text-slate-100">{test.name}</p>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-bold ${
                    test.passed ? "bg-teal-300 text-slate-950" : "bg-amber-300 text-slate-950"
                  }`}
                >
                  {test.passed ? "pass" : "fail"}
                </span>
              </div>
              {test.message ? (
                <p className="mt-2 text-xs leading-5 text-slate-400">{test.message}</p>
              ) : null}
              {!test.passed ? (
                <pre className="mt-3 overflow-x-auto text-xs leading-6 text-slate-300">
                  {JSON.stringify({ expected: test.expected, actual: test.actual }, null, 2)}
                </pre>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      {result.pysparkResults ? (
        <div className="mt-5 space-y-3">
          {result.pysparkResults.map((test) => (
            <div key={test.name} className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-slate-100">{test.name}</p>
                  <p className="mt-1 text-xs leading-5 text-slate-400">{test.message}</p>
                </div>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-bold ${
                    test.passed ? "bg-teal-300 text-slate-950" : "bg-amber-300 text-slate-950"
                  }`}
                >
                  {test.passed ? "pass" : "fail"}
                </span>
              </div>
              {test.actual || test.expected ? (
                <div className={`mt-4 grid gap-3 ${test.passed ? "" : "lg:grid-cols-2"}`}>
                  {test.actual ? <MiniResultTable title="Your output" table={test.actual} /> : null}
                  {!test.passed && test.expected ? (
                    <MiniResultTable title="Expected output" table={test.expected} />
                  ) : null}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      {result.reviewResults ? (
        <div className="mt-5 rounded-3xl border border-slate-800 bg-slate-950/70 p-4">
          <p className="text-sm font-semibold text-slate-100">Production fix checklist</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {result.reviewResults.map((item) => (
              <span
                key={item.keyword}
                className={`rounded-full px-3 py-1 text-xs font-bold ${
                  item.matched ? "bg-teal-300 text-slate-950" : "bg-slate-800 text-slate-300"
                }`}
              >
                {item.matched ? "hit" : "missing"}: {item.keyword}
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function MiniResultTable({
  title,
  table
}: {
  title: string;
  table: BrowserSqlResultTable;
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-950/70">
      <p className="border-b border-slate-800 px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">
        {title}
      </p>
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-[11px] text-slate-200">
          <thead>
            <tr>
              {table.columns.map((column) => (
                <th key={column} className="px-3 py-2 font-semibold text-slate-400">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {table.rows.length > 0 ? (
              table.rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((cell, cellIndex) => (
                    <td key={`${rowIndex}-${cellIndex}`} className="px-3 py-2 font-mono">
                      {String(cell ?? "NULL")}
                    </td>
                  ))}
                </tr>
              ))
            ) : (
              <tr>
                <td className="px-3 py-3 text-slate-500" colSpan={Math.max(table.columns.length, 1)}>
                  No rows
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
