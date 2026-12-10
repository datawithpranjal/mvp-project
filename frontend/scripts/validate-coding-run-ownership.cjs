const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

// Execute actual component handlers in separate render closures, sharing refs/state.
// Only validator/account/network boundaries use disposable synthetic fixtures.
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(process.env.OWNERSHIP_SOURCE || path.join(root, 'components/labs/BrowserCodingLab.tsx'), 'utf8');
const ast = ts.createSourceFile('lab.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function find(predicate) {
  let found;
  function walk(node) { if (predicate(node)) found = node; else ts.forEachChild(node, walk); }
  walk(ast); assert(found); return found;
}
const fn = name => find(n => ts.isFunctionDeclaration(n) && n.name?.text === name).getText(ast);
const functions = ['pysparkUnavailableResult', 'clearLabGradingMessage', 'currentEditorAnswer', 'dismissSavedResult', 'restoreSavedResult', 'operationAccountCurrent', 'operationVisible', 'invalidateLabOperation', 'beginLabOperation', 'finishLabOperation', 'showOperationResult', 'showOperationMessage', 'getAttemptKey', 'requireLoginForValidation', 'runSampleCheck', 'submitLab', 'switchLab', 'editAnswer', 'returnToLibrary', 'reconcileAnswers', 'clearStaleVisibleFeedback', 'visibleFeedbackMatches'].filter(name=>source.includes('function '+name+'('));
const labels = {};
for (const handler of ['runSampleCheck', 'submitLab']) {
  const button = find(n => ts.isJsxElement(n) && n.openingElement.tagName.getText(ast) === 'button' && n.openingElement.attributes.properties.some(a => a.name?.getText(ast) === 'onClick' && a.initializer?.getText(ast) === '{' + handler + '}'));
  labels[handler] = button.children.find(n => ts.isJsxExpression(n) && n.expression?.getText(ast).includes('runningAction')).expression.getText(ast);
}
// Label expressions contain quotes; compile directly rather than serializing them.
const resultGate = find(n => ts.isConditionalExpression(n) && n.whenTrue.getText(ast).startsWith('<ResultPanel')).condition.getText(ast);
const messageGate = find(n => ts.isConditionalExpression(n) && n.condition.getText(ast).startsWith('workspaceMessage')).condition.getText(ast);
const introLabel = find(n => ts.isVariableDeclaration(n) && n.name.getText(ast) === 'introRunningLabel').initializer.getText(ast);
const syncAuthSource = find(n => ts.isVariableDeclaration(n) && n.name.getText(ast) === 'syncAuth').initializer.getText(ast);
const draftExports = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(root,'lib/coding-draft-conflicts.ts'),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText,{exports:draftExports,Date,console});
const compiled = ts.transpileModule(functions.map(fn).join('\n') + '\nfunction dispatchAuthChange(){return ('+syncAuthSource+')();}' + `\nfunction renderedResultAllowed(){return Boolean(${resultGate})}\nfunction renderedMessageAllowed(){return Boolean(${messageGate})}\nfunction labels(){const introRunningLabel=${introLabel};return {sample:${labels.runSampleCheck},submit:${labels.submitLab}}}`, {compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText;
function deferred() { let resolve, reject; const promise = new Promise((a,b) => {resolve=a;reject=b;}); return {promise,resolve,reject}; }
class ApiError extends Error {constructor(message,status){super(message);this.status=status;}}
class ApiTransportError extends Error {}
class ApiDecodeError extends Error {constructor(message,status){super(message);this.status=status;}}
function fixture(member = true) {
  const labs = ['a','b'].map(slug => ({slug, track:'pyspark', validationMode:'pyspark', isFree:true, starterCode:slug+' starter'}));
  const state = {result:null,mode:null,action:null,message:'Account notice.',phase:null,user:member?{id:'owned-user'}:null,token:member?'owned-token':null,requests:[],local:[],remote:[],events:[],answers:{a:'a edited'},progress:{},remoteProgress:{}};
  const refs = {feedbackUserIdRef:{current:member?'owned-user':undefined},visibleResultOwnerRef:{current:null},dismissedResultsRef:{current:new Set()},operationRef:{current:null},selectedSlugRef:{current:'a'},trackRef:{current:'pyspark'},answersRef:{current:state.answers},pendingAttemptRef:{current:{}},draftSessionRef:{current:null}};
  const update = (key,value) => {state[key] = typeof value === 'function' ? value(state[key]) : value;};
  function render(slug = refs.selectedSlugRef.current) {
    const lab = labs.find(x => x.slug === slug);
    const c = {...refs,labs,selectedLab:lab,answer:refs.answersRef.current[slug]??lab.starterCode,track:'pyspark',nextLab:labs.find(x=>x.slug!==slug),isPythonIntro:false,introRunningLabel:'Preparing Python...',isPremiumLocked:false,persistenceReady:true,draftsLoaded:true,isLibraryMode:false,draftConflict:null,authIntentKey:slug,
      getAuthToken:()=>state.token,getCurrentUser:()=>state.user,CodingDraftSession:draftExports.CodingDraftSession,sameCodingAnswers:draftExports.sameCodingAnswers,setAuthEpoch:v=>update('authEpoch',v),
      setRunningAction:v=>update('action',v),setResult:v=>update('result',v),setResultMode:v=>update('mode',v),setWorkspaceMessage:v=>update('message',v),setPythonPhase:v=>update('phase',v),setPythonError:v=>update('pythonError',v),
      setAnswers:v=>update('answers',v),setProgressMap:v=>update('progress',v),setRemoteProgress:v=>update('remoteProgress',v),setSelectedSlug:v=>{refs.selectedSlugRef.current=v;},
      setSaveStatus:()=>{},setDraftConflicts:()=>{},clearSyncFeedback:()=>{},syncFeedback:{},saveLocalDraft:()=>{},setIsAuthOpen:()=>{state.authOpened=true;},rememberAuthIntent:()=>{},
      setIsLibraryMode:()=>{},setReferenceTab:()=>{},setMobileReferenceOpen:()=>{},setWorkspaceFocusNonce:()=>{},setHintCount:()=>{},setShowSolution:()=>{},setSolutionError:()=>{},
      window:{location:{href:'https://owned.invalid/labs/pyspark'},history:{replaceState:()=>{}},scrollTo:()=>{}},URL,crypto:{randomUUID:()=> 'key-'+(++state.keySequence|| (state.keySequence=1))},Error,ApiError,ApiTransportError,ApiDecodeError,BrowserSqlError:class extends Error{},
      pythonIntroError:()=>null,isSqlSalaryEntry:()=>false,
      runPysparkLab:(selected,answer,mode,token)=>{const d=deferred();state.requests.push({...d,slug:selected.slug,answer,mode,token});return d.promise;},
      recordCodingLabAttempt:(slug,track,passed,result)=>{state.local.push({slug,passed,result});return {...state.progress,[slug]:{completed:passed}};},
      saveLearnerAttempt:async(token,type,slug,payload)=>{const record={token,type,slug,payload};state.remote.push(record);if(state.persistDeferred) await state.persistDeferred.promise;if(state.persistFail)throw Error('Owned account save failure');return {item:{latest_result:payload.result,content_id:slug}};},
      codingProgressFromRemote:item=>({completed:item.latest_result.passed===true}),sendUsageEvent:(name,payload)=>state.events.push({name,payload}),trackEvent:(name,payload)=>state.events.push({name,payload})};
    Object.defineProperty(c,'pythonPhase',{get:()=>state.phase});
    Object.defineProperty(c,'runningAction',{get:()=>state.action});
    Object.defineProperty(c,'result',{get:()=>state.result});
    Object.defineProperty(c,'workspaceMessage',{get:()=>state.message});
    Object.defineProperty(c,'remoteProgress',{get:()=>state.remoteProgress});
    vm.createContext(c);vm.runInContext(compiled,c);return c;
  }
  return {state,refs,render};
}
const result = passed => ({passed,message:passed?'Owned correct':'Owned wrong'});
const completed = [];
async function check(name,run){await run();completed.push(name);}
async function main(){
  for(const member of [false,true]) for(const action of ['runSampleCheck','submitLab']) for(const kind of ['correct','wrong','failure']) await check(`${member?'member':'guest'}/${action}/${kind}`,async()=>{
    const f=fixture(member),c=f.render(),s=f.state,p=c[action]();
    if(!member&&action==='submitLab'){assert.equal(s.requests.length,0);assert(s.authOpened);await p;return;}
    assert.equal(s.requests.length,1);assert.equal(s.requests[0].mode,action==='runSampleCheck'?'sample':'hidden');
    assert.deepEqual(JSON.parse(JSON.stringify(c.labels())),action==='runSampleCheck'?{sample:'Running sample...',submit:'Submit for completion'}:{sample:'Run sample',submit:'Submitting...'});
    if(kind==='failure')s.requests[0].reject(Error('Owned unavailable'));else s.requests[0].resolve(result(kind==='correct'));
    await p;assert.equal(s.action,null);assert.equal(s.remote.length,action==='submitLab'&&kind!=='failure'?1:0);assert.equal(s.local.length,s.remote.length);
    if(action==='runSampleCheck')assert(!s.events.some(e=>/submitted|completed/.test(e.name)));
  });
  for(const action of ['runSampleCheck','submitLab']) for(const kind of ['correct','wrong','failure']) await check(`A-${action}/${kind}/switch-B-with-new-run`,async()=>{
    const f=fixture(),a=f.render(),s=f.state,old=a[action]();a.switchLab('b');const b=f.render(),next=b.runSampleCheck();assert.equal(s.action,'sample');
    if(kind==='failure')s.requests[0].reject(Error('Late A error'));else s.requests[0].resolve(result(kind==='correct'));
    await old;assert.equal(s.result,null);assert.equal(s.message,'');assert.equal(s.action,'sample');assert.equal(s.mode,'sample');
    assert.equal(s.remote.length,action==='submitLab'&&kind!=='failure'?1:0);assert(s.remote.every(x=>x.slug==='a'));assert(s.local.every(x=>x.slug==='a'));assert(!s.progress.b);
    s.requests[1].resolve(result(false));await next;assert.equal(s.result.passed,false);assert.equal(s.action,null);
  });
  await check('synchronous-double-action-is-single-request',async()=>{const f=fixture(),c=f.render(),p=c.runSampleCheck();await c.submitLab();await c.runSampleCheck();assert.equal(f.state.requests.length,1);f.state.requests[0].resolve(result(true));await p;});
  for(const action of ['runSampleCheck','submitLab']) await check(`${action}/same-exercise-edit-and-newer-request`,async()=>{
    const f=fixture(),a=f.render(),s=f.state,old=a[action]();a.editAnswer('new A code');const newer=f.render(),p=newer.runSampleCheck();s.requests[0].resolve(result(true));await old;
    assert.equal(s.result,null);assert.equal(s.action,'sample');assert.equal(s.requests[1].answer,'new A code');s.requests[1].resolve(result(false));await p;assert.equal(s.result.passed,false);
  });
  await check('A-B-A-return-does-not-revive-A-result',async()=>{const f=fixture(),a=f.render(),p=a.runSampleCheck();a.switchLab('b');f.render().switchLab('a');f.state.requests[0].resolve(result(true));await p;assert.equal(f.state.result,null);});
  for(const action of ['runSampleCheck','submitLab']) await check(`${action}/account-switch-before-response`,async()=>{const f=fixture(),c=f.render(),p=c[action]();f.state.token='other-token';f.state.user={id:'other-user'};c.invalidateLabOperation();f.state.requests[0].resolve(result(true));await p;assert.equal(f.state.result,null);assert.equal(f.state.local.length,0);assert.equal(f.state.remote.length,0);});
  for(const failure of [false,true]) await check(`explicit-A-persistence-after-B/${failure?'failure':'success'}`,async()=>{
    const f=fixture(),c=f.render(),s=f.state;s.persistDeferred=deferred();s.persistFail=failure;const p=c.submitLab();s.requests[0].resolve(result(true));await new Promise(setImmediate);assert.equal(s.remote.length,1);c.switchLab('b');const b=f.render(),next=b.runSampleCheck();s.persistDeferred.resolve();await p;assert.equal(s.message,'');assert.equal(s.result,null);assert.equal(s.action,'sample');assert.equal(s.remote[0].slug,'a');s.requests[1].resolve(result(false));await next;
  });
  await check('A-and-B-save-retries-keep-separate-idempotency-keys',async()=>{
    const f=fixture(),a=f.render(),s=f.state;s.persistFail=true;s.persistDeferred=deferred();const aSave=s.persistDeferred;
    const first=a.submitLab();s.requests[0].resolve(result(true));await new Promise(setImmediate);a.switchLab('b');
    const b=f.render();s.persistDeferred=deferred();const bSave=s.persistDeferred;const second=b.submitLab();s.requests[1].resolve(result(true));await new Promise(setImmediate);
    const aKey=s.remote[0].payload.idempotency_key,bKey=s.remote[1].payload.idempotency_key;assert.notEqual(aKey,bKey);
    aSave.resolve();await first;bSave.resolve();await second;
    assert.equal(f.render('a').getAttemptKey('a','a edited'),aKey);
    assert.equal(f.render('b').getAttemptKey('b','b starter'),bKey);
  });
  await check('account-switch-while-explicit-save-is-in-flight',async()=>{
    const f=fixture(),c=f.render(),s=f.state;s.persistDeferred=deferred();const p=c.submitLab();s.requests[0].resolve(result(true));await new Promise(setImmediate);
    s.token='other-token';s.user={id:'other-user'};c.invalidateLabOperation();s.persistDeferred.resolve();await p;
    assert.equal(s.result,null);assert.equal(Object.keys(s.remoteProgress).length,0);assert(!s.events.some(e=>/submitted|completed/.test(e.name)));
  });
  for(const action of ['runSampleCheck','submitLab']) for(const kind of ['503','transport','decode','401','403','ordinary']) await check(`${action}/typed-${kind}`,async()=>{
    const f=fixture(),c=f.render(),s=f.state;const warning='Result shown, but it could not be saved to your account. Please retry submit.';
    s.message=warning+' Correct. Passed full validation and edge-case checks.';
    const p=c[action]();const error=kind==='transport'?new ApiTransportError('Synthetic transport'):kind==='decode'?new ApiDecodeError('Synthetic decode',200):kind==='ordinary'?Error('Synthetic ordinary'):new ApiError('Synthetic status',Number(kind));
    s.requests[0].reject(error);await p;
    assert.equal(s.remote.length,0);assert.equal(s.local.length,0);
    if(['503','transport','decode'].includes(kind)){assert.equal(s.result.status,'unavailable');assert.equal(s.result.passed,null);assert.equal(s.message,warning);assert(!s.result.table&&!s.result.pysparkResults);}
    else {assert.equal(s.result.passed,false);assert.notEqual(s.result.status,'unavailable');}
  });
  for(const prior of [true,false]) for(const action of ['runSampleCheck','submitLab']) await check(`actual-${prior?'correct':'wrong'}-save-warning/${action}/unavailable`,async()=>{
    const f=fixture(),c=f.render(),s=f.state;c.selectedLab.practiceGuidance={};s.persistFail=true;const first=c.submitLab();s.requests[0].resolve(result(prior));await first;
    assert(s.message.startsWith('Result shown, but it could not be saved to your account. Please retry submit.'));
    const p=c[action]();s.requests[1].reject(new ApiError('Synthetic unavailable',503));await p;
    assert.equal(s.message,'Result shown, but it could not be saved to your account. Please retry submit.');assert.equal(s.result.passed,null);assert.equal(s.remote.length,1);assert.equal(s.local.length,1);
  });
  await check('saved-result-restoration-requires-matching-code-account-and-no-new-work',async()=>{
    const f=fixture(),c=f.render(),s=f.state;s.remoteProgress.a={latestResult:result(true),answer:'a edited',ownerId:'owned-user'};
    c.restoreSavedResult();assert.equal(s.result.passed,true);s.result=null;
    s.remoteProgress.a.answer='old A code';c.restoreSavedResult();assert.equal(s.result,null);
    s.remoteProgress.a.answer='a edited';s.remoteProgress.a.ownerId='other-user';c.restoreSavedResult();assert.equal(s.result,null);
    s.remoteProgress.a.ownerId='owned-user';const p=c.runSampleCheck();c.restoreSavedResult();assert.equal(s.result,null);
    s.requests[0].reject(new ApiError('Unavailable',503));await p;s.result=null;c.restoreSavedResult();assert.equal(s.result,null);
    c.editAnswer('new code');s.remoteProgress.a.answer='new code';c.restoreSavedResult();assert.equal(s.result,null);
  });
  await check('attempt-idempotency-key-is-account-and-track-scoped',async()=>{
    const f=fixture(),c=f.render(),s=f.state;const first=c.getAttemptKey('a','a edited');s.user={id:'other-user'};s.token='other-token';
    const second=c.getAttemptKey('a','a edited');assert.notEqual(first,second);s.user={id:'owned-user'};s.token='owned-token';assert.equal(c.getAttemptKey('a','a edited'),first);
    c.track='python';assert.notEqual(c.getAttemptKey('a','a edited'),first);
  });
  await check('Python-pending-label-belongs-to-initiating-action',async()=>{const f=fixture(),c=f.render();c.isPythonIntro=true;f.state.phase={slug:'a',phase:'preparing'};const p=c.runSampleCheck();assert.deepEqual(JSON.parse(JSON.stringify(c.labels())),{sample:'Preparing Python...',submit:'Submit for completion'});f.state.requests[0].resolve(result(true));await p;});
  for(const action of ['runSampleCheck','submitLab']) await check(`Python/${action}/preparing-checking-and-stale-phase`,async()=>{
    const f=fixture(),c=f.render(),s=f.state;c.selectedLab.track='python';c.selectedLab.testCases=[{}];c.isPythonIntro=true;c.track='python';f.refs.trackRef.current='python';
    let phaseCallback;const d=deferred();c.runPythonLab=(lab,code,cases,mode,token,onPhase)=>{phaseCallback=onPhase;onPhase('preparing');return d.promise;};
    const p=c[action]();assert.equal(c.labels()[action==='runSampleCheck'?'sample':'submit'],'Preparing Python...');
    phaseCallback('checking');assert.equal(c.labels()[action==='runSampleCheck'?'sample':'submit'],'Checking your code...');
    assert.equal(c.labels()[action==='runSampleCheck'?'submit':'sample'],action==='runSampleCheck'?'Submit for completion':'Run sample');
    c.switchLab('b');phaseCallback('preparing');assert.equal(s.phase,null);d.resolve(result(true));await p;assert.equal(s.result,null);
  });
  await check('grading-cleanup-preserves-account-warning-and-unmatched-context',async()=>{const c=fixture().render();const warning='Result shown, but it could not be saved to your account. Please retry submit.';assert.equal(c.clearLabGradingMessage(warning+' Correct. Passed full validation and edge-case checks.'),warning);assert.equal(c.clearLabGradingMessage('Unmatched context.'),'Unmatched context.');});
  for(const passed of [true,false]) for(const destination of ['guest','other-account']) await check(`settled-${passed?'correct':'wrong'}-to-${destination}`,async()=>{
    const f=fixture(),c=f.render(),s=f.state;c.reconcileAnswers({a:'a edited'});
    const p=c.submitLab();s.requests[0].resolve(result(passed));await p;
    assert.equal(f.refs.operationRef.current,null);assert.equal(s.result.passed,passed);
    const progressBefore=JSON.stringify(s.progress),remoteBefore=JSON.stringify(s.remoteProgress);
    s.user=destination==='guest'?null:{id:'other-owned-user'};s.token=destination==='guest'?null:'other-owned-token';
    c.dispatchAuthChange();assert.equal(s.result,null,'Settled result must clear on actual owner change');assert.equal(s.mode,null);assert.equal(s.message,'');assert.equal(s.pythonError,null);
    c.reconcileAnswers({a:destination==='guest'?'a guest starter':'a other-owned draft'});
    assert.equal(f.refs.answersRef.current.a,destination==='guest'?'a guest starter':'a other-owned draft');
    assert.equal(JSON.stringify(s.progress),progressBefore);assert.equal(JSON.stringify(s.remoteProgress),remoteBefore);assert.equal(s.local.length,1);assert.equal(s.remote.length,1);
  });
  for(const passed of [true,false]) for(const replacement of ['replacement draft','']) await check(`idle-${passed?'correct':'wrong'}-answer-replaced-${replacement?'text':'empty'}`,async()=>{
    const f=fixture(),c=f.render(),s=f.state;c.reconcileAnswers({a:'a edited'});const p=c.submitLab();s.requests[0].resolve(result(passed));await p;
    const progressBefore=JSON.stringify(s.progress);c.reconcileAnswers({a:replacement});
    assert.equal(s.result,null,'Idle effective-answer change must clear settled result');assert.equal(s.mode,null);assert.equal(s.message,'');assert.equal(f.refs.answersRef.current.a,replacement);assert.equal(JSON.stringify(s.progress),progressBefore);
  });
  for(const passed of [true,false]) await check(`settled-${passed?'correct':'wrong'}-same-owner-answer-refresh-retains-feedback`,async()=>{
    const f=fixture(),c=f.render(),s=f.state;c.reconcileAnswers({a:'a edited'});const p=c.submitLab();s.requests[0].resolve(result(passed));await p;const savedResult=s.result,savedMessage=s.message;
    s.token='owned-refreshed-token';c.dispatchAuthChange();c.reconcileAnswers({a:'a edited'});
    assert.equal(s.result,savedResult);assert.equal(s.message,savedMessage);assert.equal(s.mode,'full');
  });
  for(const passed of [true,false]) await check(`settled-${passed?'correct':'wrong'}-warning-stays-same-account-only`,async()=>{
    const f=fixture(),c=f.render(),s=f.state;c.reconcileAnswers({a:'a edited'});c.selectedLab.practiceGuidance={};s.persistFail=true;
    const p=c.submitLab();s.requests[0].resolve(result(passed));await p;
    const warning='Result shown, but it could not be saved to your account. Please retry submit.';
    c.reconcileAnswers({a:'idle new answer'});assert.equal(s.message,warning);assert.equal(s.result,null);
    s.user=null;s.token=null;c.dispatchAuthChange();assert.equal(s.message,'');
  });
  await check('restored-matching-feedback-remains-owned-after-settlement',async()=>{
    const f=fixture(),c=f.render(),s=f.state;c.reconcileAnswers({a:'a edited'});s.remoteProgress.a={latestResult:result(true),answer:'a edited',ownerId:'owned-user'};
    c.restoreSavedResult();assert(c.renderedResultAllowed());const restored=s.result;s.token='owned-refreshed';c.dispatchAuthChange();c.reconcileAnswers({a:'a edited'});assert.equal(s.result,restored);
    c.reconcileAnswers({a:''});assert.equal(s.result,null);assert(!c.renderedResultAllowed());
  });
  await check('render-gates-hide-settled-feedback-before-transition-effects',async()=>{
    const f=fixture(),c=f.render(),s=f.state;c.reconcileAnswers({a:'a edited'});const p=c.submitLab();s.requests[0].resolve(result(true));await p;
    assert(c.renderedResultAllowed());assert(c.renderedMessageAllowed());s.user={id:'other-owned-user'};s.token='other-owned-token';
    assert(!c.renderedResultAllowed());assert(!c.renderedMessageAllowed());s.user={id:'owned-user'};s.token='owned-token';
    f.refs.answersRef.current={a:'replacement before effect'};assert(!c.renderedResultAllowed());assert(!c.renderedMessageAllowed());
  });
  console.log(JSON.stringify({pass:completed.length,cases:completed,method:'Actual AST-extracted candidate handlers, per-render closures, real shared refs; deferred synthetic validation/account boundaries. No real account/network writes.'},null,2));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
