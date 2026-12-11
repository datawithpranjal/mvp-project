// Execute the actual old/new handlers and progress modules against owned boundaries.
const fs = require('fs'), path = require('path'), vm = require('vm');
const cp = require('child_process'), assert = require('assert/strict'), crypto = require('crypto');
const ts = require('typescript'), React = require('react');
const {renderToStaticMarkup} = require('react-dom/server');
const root = path.resolve(__dirname, '../..');
const base = '4379f012ae9f66380b2cdf76494de4acaad4eea9';
const candidateRef = process.argv.find(x => x.startsWith('--candidate-ref='))?.split('=')[1];
const sourcePath = 'frontend/components/scenarios/ScenarioWorkspace.tsx';
const read = (file, ref) => ref ? cp.execFileSync('git', ['show', `${ref}:${file}`], {cwd:root, encoding:'utf8'}) : fs.readFileSync(path.join(root,file),'utf8');
const before = read(sourcePath,base), after = read(sourcePath,candidateRef);
const compile = text => ts.transpileModule(text,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
function ast(text) {
  const file = ts.createSourceFile('workspace.tsx',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  function find(test) { let found; function visit(n){if(!found&&test(n))found=n;ts.forEachChild(n,visit);}visit(file);assert(found,'Missing source node');return found; }
  return {source:text,fn:name=>find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name).getText(file), variable:name=>find(n=>ts.isVariableDeclaration(n)&&n.name.getText(file)===name).initializer.getText(file)};
}
const parseBefore = ast(before), parseAfter = ast(after);
const clean = x => JSON.parse(JSON.stringify(x));
const checks = [], comparisons = [];
function check(name, body) { body(); checks.push({name,pass:true}); }
const fixedTime = Date.parse('2026-12-11T06:30:00Z');
class Clock extends Date { constructor(...args){super(...(args.length?args:[fixedTime]));} static now(){return fixedTime;} }
const rubric = {rootCause:20,correctness:20,productionThinking:20,tradeoffs:20,communication:20};
const words = 'root cause grain skew duplicate timezone late idempotent partition join fix where group by dedup row_number overwrite merge mapping monitor alert reconcile checkpoint backfill quarantine test validation trade cost latency sla risk accuracy rerun replay because first then impact business verify';
function fixture(source, option={}) {
  const store={}, requests=[], events=[], ui={}; let uuid=0;
  const win={localStorage:{getItem:k=>store[k]??null,setItem:(k,v)=>store[k]=v},dispatchEvent:e=>events.push(['storage-event',e.type])};
  const environment={window:win,Date:Clock,crypto:{randomUUID:()=>`owned-${++uuid}`},Event:class {constructor(type){this.type=type}},console:{...console,error:()=>{}},require, exports:{}};
  function load(file) {const env={...environment,exports:{}};vm.runInNewContext(compile(read(file)),env);return env.exports;}
  const progress=load('frontend/lib/progress.ts'), evaluator=load('frontend/lib/scenarioEvaluator.ts'), remote=load('frontend/lib/learner-progress.ts');
  const scenario={slug:'owned-scenario',id:'owned',title:'Owned example',domain:'sql',scenarioType:option.mcq?'mcq':option.sql?'broken_sql':option.pyspark?'broken_pyspark':'interview_explanation',isFree:true,businessContext:'Fictional task',problemStatement:'Owned task',tasks:['Owned task'],modelSolution:'Owned fixture only',productionExplanation:'Owned explanation',commonMistakes:[],followUps:[],evaluationRubric:rubric,mcqOptions:[{id:'a',isCorrect:true,text:'Owned correct choice'},{id:'b',isCorrect:false,text:'Owned wrong choice'}],sampleTables:option.sql?[{name:'owned',columns:['value'],rows:[[1]]}]:undefined,expectedSql:option.sql?'SELECT 1':undefined};
  const user={id:'owned-member'};
  if(!option.guest)store['data-engineering-scenario-playground-auth-session-v1']=JSON.stringify({user});
  const context={...environment,...progress,...evaluator,...remote,scenario,answer:option.answer??words,interviewAnswer:'',selectedOptionId:option.choice??'a',selectedDiagnosisId:'',selectedDiagnosis:null,hintsRevealed:0,canRunSql:!!option.sql,canRunPyspark:!!option.pyspark,persistenceReady:!option.loading,completionStatus:'idle',evaluation:null,progress:null,nextScenario:{slug:'owned-next'},recoveryEnabled:false,authIntentKey:'owned-intent',pendingAttemptRef:{current:{slug:'',answer:'',key:''}},validationRunRef:{current:null},sqlEditorRevision:{current:0},sqlSampleRun:{current:null},activeScenarioRef:{current:scenario.slug},recoveryMountedRef:{current:true},isValidationChecking:false,
    getAuthToken:()=>option.guest?null:'owned-token',getCurrentUser:()=>option.guest?null:user,readAttemptScope:()=>null,isCurrentAttemptScope:()=>true,rememberAuthIntent:(...x)=>events.push(['intent',...x]),trackEvent:(...x)=>events.push(['analytics',...x]),sendUsageEvent:(...x)=>events.push(['usage',...x]),clearSqlSample:()=>{},
    saveLearnerDraft:async (...args)=>{requests.push(['draft',...clean(args)]);if(option.failSave)throw Error('Owned account failure');return {item:remoteItem()};},
    saveLearnerAttempt:async (...args)=>{requests.push(['attempt',...clean(args)]);if(option.failSave)throw Error('Owned account failure');return {item:remoteItem()};},
    validateSqlOutput:async (...args)=>{requests.push(['sql',...clean(args)]);if(option.unavailable)throw Error('Owned checker unavailable');return {passed:!option.wrong,message:option.wrong?'Owned mismatch':'Owned supplied data matched',actual:{columns:['value'],rows:[[option.wrong?0:1]]},expected:{columns:['value'],rows:[[1]]}};},
    validatePysparkScenario:async (...args)=>{requests.push(['pyspark',...clean(args)]);if(option.unavailable)throw Error('Owned checker unavailable');return {passed:!option.wrong,mode:args[1].mode,message:'Owned PySpark result',execution_engine:'owned',tests:[{name:'Owned finite check',passed:!option.wrong,message:'Owned example'}]};},
    evaluateScenarioWithAi:async (...args)=>{requests.push(['ai',...clean(args)]);if(!option.ai)throw Error('Owned AI unavailable');const e=evaluator.evaluateScenarioAnswer(scenario,context.answer);return {score:e.score,verdict:e.verdict,strengths:e.strengths,gaps:e.gaps,improved_answer:e.improvedAnswer,rubric_breakdown:{root_cause:e.rubricBreakdown.rootCause,correctness:e.rubricBreakdown.correctness,production_thinking:e.rubricBreakdown.productionThinking,tradeoffs:e.rubricBreakdown.tradeoffs,communication:e.rubricBreakdown.communication},mode:'openai',model:'owned-synthetic-ai'};}
  };
  function remoteItem(){const p=progress.getScenarioProgress(scenario.slug);return {content_type:'scenario',content_id:scenario.slug,completed:p.completed,completed_at:p.completedAt,hints_revealed:p.hintsRevealed,draft_answer:p.draftAnswer,draft_interview_answer:p.draftInterviewAnswer,updated_at:new Clock().toISOString(),attempts:p.attempts.map(a=>({id:a.id,created_at:a.attemptedAt,passed:a.passed,answer:a.answer,message:a.message})),latest_result:p.latestResult,ai_feedback:p.aiFeedback};}
  for(const name of ['Progress','CompletionStatus','CompletionMessage','AutoSaveStatus','DraftMessage','ModelSolutionVisible','ShowRevealConfirmation','WorkspaceStep','IsAuthOpen','IsChecking','IsSqlSampleChecking','SqlSampleResult','SqlExecution','PysparkExecution','EvaluationNotice','Evaluation'])context['set'+name]=value=>{const key=name[0].toLowerCase()+name.slice(1);ui[key]=typeof value==='function'?value(ui[key]):value;context[key]=ui[key];};
  const parser=ast(source);vm.createContext(context);vm.runInContext(compile(['completeLab','checkAnswer','runSampleCheck','getAttemptKey','saveDraft','requireLoginForValidation','requestModelSolution','revealModelSolution'].map(parser.fn).join('\n')),context);
  if(option.historical)progress.markScenarioCompleted(scenario.slug);
  if(option.failedHistory)progress.recordScenarioAttempt(scenario.slug,{passed:false,answer:'Owned wrong history',message:'Owned mismatch history'});
  const snapshot=()=>clean({store,requests,events});
  return {context,progress,ui,requests,events,snapshot,scenario,option};
}
async function parity(name,options,operation,verify) {
  const a=fixture(before,{...options}), b=fixture(after,{...options});
  await operation(a);await operation(b);
  check(name+' storage/request/event parity',()=>assert.deepEqual(b.snapshot(),a.snapshot()));
  const oldBytes=JSON.stringify(a.snapshot()),newBytes=JSON.stringify(b.snapshot());
  assert.equal(newBytes,oldBytes);
  comparisons.push({name,before_sha256:crypto.createHash('sha256').update(oldBytes).digest('hex'),after_sha256:crypto.createHash('sha256').update(newBytes).digest('hex'),bytes:Buffer.byteLength(newBytes),identical_bytes:true,owned_snapshot:b.snapshot()});
  if(verify)check(name+' boundary',()=>verify(b));
}
function expression(parser,name,scope){return vm.runInNewContext(parser.variable(name),scope);}
function renderFunction(source,name,props){const env={exports:{},require:specifier=>specifier==='react/jsx-runtime'?require('react/jsx-runtime'):require(specifier)};vm.runInNewContext(compile([ast(source).fn('ResultTable'),ast(source).fn(name)].join('\n')),env);return renderToStaticMarkup(React.createElement(env[name],props));}
function noticeView(source, values={}) {
  const start=source.indexOf('  const feedbackReadyMessage =');
  const end=source.indexOf('  const completionButtonDisabled =',start);
  assert(start>=0&&end>start);
  const scope={canRunPyspark:false,canRunSql:false,scenario:{scenarioType:'interview_explanation'},draftMessage:null,completionMessage:null,autoSaveStatus:'Saved to your account',...values};
  vm.runInNewContext(compile(source.slice(start,end)+'\nresult={draft:displayedDraftMessage,completion:displayedCompletionMessage,notice:typeof currentSaveNotice!=="undefined"?currentSaveNotice:accountSaveWarning};'),scope);
  return clean(scope.result);
}
async function saveNoticeChecks() {
  const parentRef='35721aec57778bd21f7f4de9f1b183a8633449d2',parent=read(sourcePath,parentRef),rows=[],failures=[],parityRows=[];
  const verify=(name,condition)=>{rows.push({name,pass:!!condition});if(!condition)failures.push(name);};
  const flush=async()=>{for(let i=0;i<4;i++)await Promise.resolve();};
  async function sequence(source,manual) {
    const f=fixture(source,{historical:true,failedHistory:true}),c=f.context,stages=[],queue=[];
    if(manual)await c.completeLab();
    else {c.setCompletionMessage('Completed and saved to your account.');c.setDraftMessage('Correct. This scenario is completed.');c.setAutoSaveStatus('Saved to your account');}
    c.saveLearnerDraft=(...args)=>{f.requests.push(['draft',...clean(args)]);return new Promise((resolve,reject)=>queue.push({resolve,reject}));};
    const capture=name=>stages.push({name,autoSaveStatus:c.autoSaveStatus,draftMessage:c.draftMessage,completionMessage:c.completionMessage,view:noticeView(source,c),snapshot:f.snapshot()});
    capture('matching prior completion acknowledgement');
    async function save(name,success) {c.saveDraft();capture(name+' pending');const request=queue.shift();assert(request);if(success)request.resolve({});else request.reject(Error('Owned save failed'));await flush();capture(name+(success?' success':' failure'));}
    await save('first draft save',true);
    c.answer='Owned later draft; retain failed history';
    await save('later draft save',false);
    await save('retry one',false);
    await save('retry two',true);
    assert.equal(f.progress.getScenarioProgress(f.scenario.slug).attempts.length,1);
    assert.equal(f.progress.getScenarioProgress(f.scenario.slug).attempts[0].passed,false);
    assert(f.progress.getScenarioProgress(f.scenario.slug).completed);
    return {stages,snapshot:f.snapshot()};
  }
  for(const manual of [false,true]) {
    const old=await sequence(parent,manual),next=await sequence(after,manual),name=manual?'manual review':'legacy completion';
    const oldBytes=JSON.stringify(old.snapshot),newBytes=JSON.stringify(next.snapshot);assert.equal(newBytes,oldBytes);
    parityRows.push({name,bytes:Buffer.byteLength(newBytes),before_sha256:crypto.createHash('sha256').update(oldBytes).digest('hex'),after_sha256:crypto.createHash('sha256').update(newBytes).digest('hex'),identical:true,stages:next.stages});
    for(const stage of next.stages) {
      if(stage.name==='matching prior completion acknowledgement')verify(name+' current initial acknowledgement',!!stage.view.completion);
      else if(stage.name.endsWith('pending')||stage.name.endsWith('failure')) {
        verify(name+' '+stage.name+' suppresses stale draft success',stage.name==='first draft save pending'
          ? stage.view.draft!=='Draft saved to your account.' : stage.view.draft===null);
        verify(name+' '+stage.name+' suppresses stale completion success',stage.view.completion===null);
        verify(name+' '+stage.name+' announces current status',stage.view.notice===stage.autoSaveStatus);
      } else {
        verify(name+' '+stage.name+' shows current draft acknowledgement',stage.view.draft==='Draft saved to your account.');
        verify(name+' '+stage.name+' does not revive old completion acknowledgement',stage.view.completion===null);
      }
    }
  }
  for(const status of ['Saving to your account...','Account sync failed — retry save'])for(const warning of ['Owned unrelated warning. Keep this context.','AI evaluation could not run: Owned failure. Rubric feedback is shown instead.']) {
    const v=noticeView(after,{autoSaveStatus:status,draftMessage:warning,completionMessage:'Owned completion context retained'});
    verify(status+' preserves unrelated warning '+warning,v.draft===warning&&v.completion==='Owned completion context retained'&&v.notice===status);
  }
  for(const status of ['Saving to your account...','Account sync failed — retry save','Saved to your account']) {
    const input={canRunPyspark:true,autoSaveStatus:status,draftMessage:'Draft saved to your account.',completionMessage:'Completed and saved to your account.'};
    verify('PySpark notice parity '+status,JSON.stringify(noticeView(after,input))===JSON.stringify(noticeView(parent,input)));
  }
  const guestOld=fixture(parent,{guest:true}),guestNew=fixture(after,{guest:true});guestOld.context.saveDraft();guestNew.context.saveDraft();await flush();assert.equal(JSON.stringify(guestOld.snapshot()),JSON.stringify(guestNew.snapshot()));
  verify('guest device save remains current',noticeView(after,guestNew.context).draft==='Draft saved on this device.');
  for(const name of ['saveDraft','completeLab','checkAnswer','runSampleCheck','ScenarioPysparkResultPanel'])verify(name+' handler/panel bytes unchanged',ast(after).fn(name)===ast(parent).fn(name));
  const report={parent:parentRef,candidateRef:candidateRef??'working tree',checks:rows,failures,parity:parityRows,guest_snapshot:guestNew.snapshot(),scope:'Focused actual display-expression and deferred actual Save draft sequence. Real progress/storage modules, owned synthetic account boundary. No broad accepted suite or production/provider work repeated.'};
  const out=process.argv.find(x=>x.startsWith('--out='))?.slice(6);if(out)fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({focused_checks:rows.length,failures:failures.length,byte_identical_sequences:parityRows.length,failed_checks:failures}));assert.equal(failures.length,0,'Current save-notice transition failures');
}
(async()=>{
  if(process.argv.includes('--save-notices-only')) {await saveNoticeChecks();return;}
  for(const options of [{guest:true},{loading:true},{},{historical:true,failedHistory:true},{failSave:true}])await parity('manual '+JSON.stringify(options),options,async f=>{f.context.requestModelSolution();f.context.revealModelSolution();await f.context.completeLab();},f=>{const p=f.progress.getScenarioProgress(f.scenario.slug);assert(p.completed);assert.equal(p.attempts.length,options.failedHistory?1:0);if(options.failedHistory)assert.equal(p.attempts[0].passed,false);});
  await parity('failed review then explicit retry',{failSave:true},async f=>{await f.context.completeLab();f.option.failSave=false;await f.context.completeLab();},f=>assert.equal(f.requests.length,2));
  await parity('executable manual prohibition',{pyspark:true},f=>f.context.completeLab(),f=>assert(!f.progress.getScenarioProgress(f.scenario.slug).completed));
  await parity('failed weak submit after prior saved high score',{},async f=>{await f.context.checkAnswer();f.option.failSave=true;f.context.answer='weak';await f.context.checkAnswer();},f=>{const p=f.progress.getScenarioProgress(f.scenario.slug);assert(p.completed);assert.equal(p.attempts.length,2);assert.equal(p.attempts[0].passed,false);});
  for(const options of [{sql:true},{sql:true,wrong:true},{sql:true,unavailable:true},{pyspark:true},{pyspark:true,wrong:true},{pyspark:true,unavailable:true},{ai:true},{},{answer:''},{answer:'weak'},{choice:'a',mcq:true},{choice:'b',mcq:true},{sql:true,wrong:true,historical:true},{failSave:true},{guest:true}])await parity('submit '+JSON.stringify(options),options,f=>f.context.checkAnswer(),f=>{const p=f.progress.getScenarioProgress(f.scenario.slug);if(options.guest)assert.equal(p.attempts.length,0);else assert.equal(p.attempts.length,1);if(options.historical)assert(p.completed);if(options.wrong||options.unavailable)assert.equal(p.attempts[0].passed,false);});
  for(const options of [{sql:true,guest:true},{sql:true,wrong:true},{sql:true,unavailable:true},{pyspark:true},{pyspark:true,wrong:true},{pyspark:true,unavailable:true}])await parity('sample '+JSON.stringify(options),options,f=>f.context.runSampleCheck(),f=>assert.equal(f.progress.getScenarioProgress(f.scenario.slug).attempts.length,0));
  check('reveal alone never completes',()=>{const f=fixture(after,{guest:true});f.context.requestModelSolution();assert(f.ui.showRevealConfirmation);f.context.revealModelSolution();assert(!f.progress.getScenarioProgress(f.scenario.slug).completed);});
  check('manual action says Mark reviewed',()=>assert.equal(expression(parseAfter,'completionButtonLabel',{completionStatus:'idle',scenarioCompleted:false}),'Mark reviewed'));
  check('legacy completed status does not invent provenance',()=>assert.equal(expression(parseAfter,'completionButtonLabel',{completionStatus:'saved',scenarioCompleted:true}),'Practice recorded'));
  check('failed account save offers review retry',()=>assert.equal(expression(parseAfter,'completionButtonLabel',{completionStatus:'error',scenarioCompleted:true}),'Retry saving review'));
  for(const message of ['Correct. This scenario is completed.','Correct. This scenario is completed. Use Next scenario when you are ready.','Not correct yet. Review the feedback, adjust your answer, and submit again.'])check('advisory notice '+message,()=>assert.equal(noticeView(after,{draftMessage:message}).draft,'Feedback ready. Review the suggestions.'));
  for(const message of ['Owned warning: account save failed.','Retry saving the previous attempt before submitting another answer.','AI evaluation could not run: Owned failure. Rubric feedback is shown instead.'])check('preserve unmatched warning '+message,()=>assert.equal(noticeView(after,{draftMessage:message}).draft,message));
  check('current sync warning remains explicit alongside advisory feedback',()=>assert.equal(noticeView(after,{autoSaveStatus:'Account sync failed — retry save'}).notice,'Account sync failed — retry save'));
  for(const completionMessage of ['Completed and saved to your account.','Review saved to your account.'])check('hide stale saved acknowledgement on current failure '+completionMessage,()=>assert.equal(noticeView(after,{autoSaveStatus:'Account sync failed — retry save',completionMessage}).completion,null));
  check('PySpark presentation/handlers retained',()=>{for(const name of ['checkAnswer','runSampleCheck','ScenarioPysparkResultPanel','requestModelSolution','revealModelSolution','saveDraft'])assert.equal(parseAfter.fn(name),parseBefore.fn(name));});
  check('finite SQL matched/mismatch labels execute actual renderer',()=>{for(const passed of [true,false]){const html=renderFunction(after,'ScenarioSqlResultPanel',{result:{passed,message:'Owned error detail',actual:{columns:['value'],rows:[[1]]},expected:{columns:['value'],rows:[[1]]}}});assert(html.includes(passed?'Visible SQL sample matched':'Visible SQL sample did not match'));assert(html.includes('This result covers the supplied data only.'));assert(html.includes('Owned error detail'));}});
  const badge=read('frontend/components/practice-status-badge.tsx',candidateRef), exports={};vm.runInNewContext(compile(badge),{exports,require});
  check('other badge consumers retain Done/New/In progress',()=>{for(const [status,label]of [['done','Done'],['new','New'],['in_progress','In progress']])assert(renderToStaticMarkup(React.createElement(exports.PracticeStatusBadge,{status})).includes(label));});
  check('per-view badge override',()=>assert(renderToStaticMarkup(React.createElement(exports.PracticeStatusBadge,{status:'done',labels:{done:'Practice recorded'}})).includes('Practice recorded')));
  const oldBadge={};vm.runInNewContext(compile(read('frontend/components/practice-status-badge.tsx',base)),{exports:oldBadge,require});
  check('all default badge markup byte-equivalent',()=>{for(const status of ['new','in_progress','done'])assert.equal(renderToStaticMarkup(React.createElement(exports.PracticeStatusBadge,{status})),renderToStaticMarkup(React.createElement(oldBadge.PracticeStatusBadge,{status})));});
  check('Core order/count/percent/stage calculations unchanged',()=>{const old=ast(read('frontend/app/roadmap/page.tsx',base)),next=ast(read('frontend/app/roadmap/page.tsx',candidateRef));for(const name of ['orderedItems','completedCount','inProgressCount','nextItem','nextStage','completionPercent','isDone','isLocked'])assert.equal(next.variable(name),old.variable(name));});
  for(const file of ['frontend/lib/progress.ts','frontend/lib/core-path-progress.ts','frontend/lib/scenarioEvaluator.ts','frontend/components/scenarios/EvaluationPanel.tsx','frontend/lib/api.ts'])check(file+' unchanged',()=>assert.equal(read(file),read(file,base)));
  const report={base,candidateRef:candidateRef??'working tree',checks,comparisons,method:'Actual AST-extracted old/new workspace handlers + real progress/evaluator/remote conversion modules, deterministic owned in-memory storage/time/auth/validation/AI boundaries. Request bodies, events, persisted strings and numeric fields compared exactly, with byte hashes and owned snapshots retained. Real renderer for SQL and default/overridden badge. Browser evidence separately required.',limits:'No real account, paid use, provider, private content, population or production proof. Existing score-based pass rule deliberately unchanged; OPS019 remains open.'};
  const out=process.argv.find(x=>x.startsWith('--out='))?.slice(6);if(out)fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({checks:checks.length,all_passed:true}));
})().catch(e=>{console.error(e);process.exitCode=1;});
