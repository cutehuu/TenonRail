'use strict';

// 只观察登记场景。仿真插件、DOM、回调、Promise 都在各自上下文创建，不能把宿主引用传给产品。
function behaviorFixture(kind, mode, action) {
  const events=[], calls=[], errors=[], receivers=Object.create(null), stringify=JSON.stringify;
  const report={events,calls,errors};
  const window=globalThis;
  window.window=window;
  window.TenonRailCrashLog={accept(probe,detail) {
    if (probe==='statusbar.chrome' || probe==='statusbar.layer' || probe==='standby.warm')
      events.push([probe,detail.reason]);
  }};
  if (kind==='status') {
    const player=mode==='chrome', stacked=mode==='stack';
    const white=action!=='dark';
    const bg=white?'rgb(255,255,255)':'rgb(12,12,12)';
    const classes={contains: c=>player && (c==='tenonrail-full-player-open'||c==='tenonrail-mode-color'),toggle(){}};
    const surface={id:player?'panel-player':'sample-layer',classList:classes,offsetHeight:320,
      className:player?'is-bg-color':'tenonrail-bar-layer',getAttribute:()=>null,getClientRects:()=>[{}],
      closest:()=>player?null:surface,querySelector:()=>null};
    const panel={...surface,id:'panel-player',className:'is-bg-color',closest:()=>null};
    const body={classList:stacked?{...classes,contains:c=>c==='tenonrail-full-player-open'||c==='tenonrail-mode-color'}:classes};
    window.document={readyState:'complete',body,documentElement:{clientWidth:360,classList:classes,style:{setProperty(){}},getAttribute:()=>null},
      getElementById:id=>id===surface.id?surface:stacked&&id===panel.id?panel:null,querySelector:q=>!player&&q.includes('.tenonrail-bar-layer')?surface:null,
      querySelectorAll:q=>!player&&q.includes('.tenonrail-bar-layer')?[surface]:[],elementsFromPoint:()=>stacked?[surface,panel]:[surface],addEventListener(){}};
    window.getComputedStyle=()=>({backgroundColor:bg,opacity:'1',display:'block',getPropertyValue:()=>bg});
    window.addEventListener=()=>{};
    window.SdyAsyncFail={reject:(name,err)=>errors.push([name,err.message])};
    const plugin={overlay:()=>Promise.resolve({top:22}),addListener:(key,handler)=>{receivers[key]=handler;},
      setLightIcons({light}) {
        calls.push(light);
        if (action==='throw') throw Error('sync');
        return action==='reject'?Promise.reject(Error('async')):Promise.resolve();
      }};
    window.Capacitor={isNativePlatform:()=>true,Plugins:{TenonRailStatusBar:plugin}};
  } else {
    window.SdyRandomRoomDoor={part:()=>null,register(){}};
    window.TenonRailAudioAccess={prefetchTrackUrl:()=>Promise.resolve(action==='empty'?'':'sample-url')};
    window.__sdyMiniCore={_nativePlug:()=>action==='absent'?null:{warmOther({trackId,url}) {
      calls.push([trackId,url]);
      return action==='reject'?Promise.reject(Error('warm')):Promise.resolve();
    }}};
  }
  Object.defineProperties(window,{
    __sdyExercise:{value() {
      if (kind==='standby') return window.SdyAudioStandby.warm({id:'sample'},'standby');
      if (action==='throw'||action==='reject') return;
      const sample={
        conflict:{light:false,whiteIcons:true,luminance:1},
        pale:{light:false,whiteIcons:true,luminance:0.80},
        threshold:{light:false,whiteIcons:true,luminance:0.20},
        hysteresis:{light:true,whiteIcons:true,luminance:0.19},
        light:{light:false,whiteIcons:false,luminance:1},
        dark:{light:true,whiteIcons:true,luminance:0.004},
        nativeDark:{light:true,whiteIcons:true,luminance:0.004},
        unknown:{light:true,luminance:-1},
        legacy:{light:true}
      }[action];
      if (receivers.statusBarContrast) receivers.statusBarContrast(sample);
    }},
    __sdyCollect:{value() {
      if (kind==='standby') report.state=window.warmFailPlay;
      return stringify(report);
    }}
  });
}

function behaviorWorker() {
  const vm=require('node:vm');
  const {kind,source,cases}=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
  const program=new vm.Script(source,{filename:'subject.js'});
  const results=[];
  for (const [mode,action] of cases) {
    const context=vm.createContext(Object.create(null),{microtaskMode:'afterEvaluate',codeGeneration:{strings:false,wasm:false}});
    const run=code=>vm.runInContext(code,context,{timeout:150});
    run('('+behaviorFixture.toString()+')('+[kind,mode,action].map(x=>JSON.stringify(x)).join(',')+')');
    program.runInContext(context,{timeout:150});
    run('__sdyExercise()');
    const capture=run('__sdyCollect()');
    if (typeof capture!=='string' || capture.length>2048) throw Error('invalid observation');
    results.push(JSON.parse(capture));
  }
  process.stdout.write(JSON.stringify(results));
}

const NATIVE='mobile/android/app/src/main/java/com/tenonrail/app/StatusBarPlugin.java';
const BAR='content/js/tenonrailStatusBar.js';
// 只认状态栏相关类型、字段、完整方法和所有直接接线。注释和无关下载功能不影响样本。
// Java 转义和文本块可能改变词法边界，未支持的语法交给独立复审，不执行输入。
function contrastKey(source) {
  if (/\\u+[0-9a-f]{4}|"""/i.test(source)) return '';
  const token=/\s+|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|[\w$]+|!=|==|>=|<=|\+\+|--|&&|\|\||->|::|[^\s]/g;
  const uses=/^(?:appliedLight|whiteOnLight|pageHint|generation|queued|reading|again|paused|nextRead|strip|pixels|onPaint|readStrip|decor|insetTopPx|applyOverlay|requestContrast|stopContrast|sampleStatusBar|stripBrightness|readSurface|preferLightIcons|finishSample|setLightIcons|setAppearanceLightStatusBars|isAppearanceLightStatusBars|notifyListeners|"statusBarContrast")$/;
  const names=/^(?:Bitmap|Canvas|Color|Rect|Build|Handler|Looper|PixelCopy|View|ViewTreeObserver|Window|WindowCompat|WindowInsetsControllerCompat|WindowInsetsCompat|JSObject|Plugin|PluginCall|PluginMethod|CapacitorPlugin)$/;
  const members=[];
  let depth=0,part=[],seen=false;
  for (const [t] of source.matchAll(token)) {
    if (/^(?:\s|\/\/|\/\*)/.test(t)) continue;
    if (t==='"'||t==="'") return '';
    part.push(t);
    if (t==='{') {
      if (++depth===1) {
        if (seen || !part.includes('StatusBarPlugin')) return '';
        seen=true;members.push(part);part=[];
      }
    } else if (t==='}') {
      if (--depth<0) return '';
      if (depth===0) { if (part.length!==1) return ''; part=[];continue; }
    }
    if (!depth && t===';') {
      if (part[0]!=='import'||part.some(n=>names.test(n))||part.includes('*')) members.push(part);
      part=[];
    } else if (depth===1 && (t===';' || t==='}')) {
      if (part.some(n=>uses.test(n)) || (part.includes('Handler') && part.includes('MAIN'))) members.push(part);
      part=[];
    }
  }
  return !seen || depth || part.length ? '' : require('node:crypto').createHash('sha256').update(JSON.stringify(members)).digest('hex');
}

// 固定桥接对象只模拟系统读写，不使用候选文本、应用目录、外部类、上报内容或编译产物。
// Previous、Reviewed 的两个方法分别逐字对齐受审的前、后实现，只有独立复审才能增加样本。
const STATUS_SAMPLE=String.raw`// Approved, fixed source only. The product never supplies code to this launcher.
// Android surfaces and the insets controller are simulated; Java executes both reviewed
// finishSample methods against identical states from separate plugin instances.
class StatusContrastSample {
    int generation = 9;
    boolean reading, paused, pageHint, again;
    Boolean appliedLight;
    boolean whiteOnLight;
    int writes, events;
    boolean white, ignoreWrite, readThrows;
    final Decor decor = new Decor();
    final Window window = new Window();
    final WindowInsetsControllerCompat controller = new WindowInsetsControllerCompat();
    JSObject last;
    final class JSObject extends java.util.HashMap<String,Object> {}
    final class Decor { boolean isAttachedToWindow() { return true; } }
    final class Window {}
    final class WindowInsetsControllerCompat {
        boolean isAppearanceLightStatusBars() {
            if (readThrows) throw new IllegalStateException();
            return !white;
        }
        void setAppearanceLightStatusBars(boolean darkIcons) {
            writes++;
            if (!ignoreWrite) white = !darkIcons;
        }
    }
    final class WindowCompat {
        WindowInsetsControllerCompat getInsetsController(Window target, Decor decor) { return controller; }
    }
    final WindowCompat WindowCompat = new WindowCompat();
    StatusContrastSample getActivity() { return this; }
    Window getWindow() { return window; }
    void requestContrast(boolean urgent) {}
    void notifyListeners(String name, JSObject data) {
        if (!"statusBarContrast".equals(name)) throw new AssertionError(name);
        last = data;
        events++;
    }

    static class Previous extends StatusContrastSample {
        static boolean preferLightIcons(double level, Boolean previous) {
            // Equal contrast occurs at Y = sqrt(0.05 * 1.05) - 0.05. Avoid flicker near it.
            return level < (previous == null ? 0.179 : previous ? 0.20 : 0.16);
        }

        private void finishSample(int token, double level) {
            reading = false;
            if (token == generation && decor != null && !paused && decor.isAttachedToWindow()) {
                boolean light = level < 0 ? pageHint : preferLightIcons(level, appliedLight);
                if (appliedLight == null || light != appliedLight) {
                    Window window = getActivity().getWindow();
                    WindowCompat.getInsetsController(window, decor).setAppearanceLightStatusBars(!light);
                    appliedLight = light;
                    JSObject event = new JSObject();
                    event.put("light", light);
                    notifyListeners("statusBarContrast", event);
                }
            }
            if (again) {
                again = false;
                requestContrast(false);
            }
        }
    }

    static class Reviewed extends StatusContrastSample {
        static boolean preferLightIcons(double level, Boolean previous) {
            // Equal contrast occurs at Y = sqrt(0.05 * 1.05) - 0.05. Avoid flicker near it.
            return level < (previous == null ? 0.179 : previous ? 0.20 : 0.16);
        }

        private void finishSample(int token, double level) {
            reading = false;
            if (token == generation && decor != null && !paused && decor.isAttachedToWindow()) {
                boolean light = level < 0 ? pageHint : preferLightIcons(level, appliedLight);
                boolean changed = appliedLight == null || light != appliedLight;
                Window window = getActivity().getWindow();
                WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decor);
                if (changed) {
                    controller.setAppearanceLightStatusBars(!light);
                    appliedLight = light;
                }
                // The requested appearance alone does not establish that the system applied it.
                Boolean whiteIcons = null;
                if (level >= 0 && level <= 1) {
                    try {
                        whiteIcons = !controller.isAppearanceLightStatusBars();
                    } catch (RuntimeException unavailable) {
                        // Unknown is not a contrast failure.
                    }
                }
                boolean mismatch = Boolean.TRUE.equals(whiteIcons) && level >= 0.20;
                if (changed || mismatch != whiteOnLight) {
                    whiteOnLight = mismatch;
                    JSObject event = new JSObject();
                    event.put("light", light);
                    event.put("luminance", level);
                    if (whiteIcons != null) event.put("whiteIcons", whiteIcons);
                    notifyListeners("statusBarContrast", event);
                }
            }
            if (again) {
                again = false;
                requestContrast(false);
            }
        }
    }

    static class Reconciled extends StatusContrastSample {
        boolean repairAttempted;
        static boolean preferLightIcons(double level, Boolean previous) {
            // Equal contrast occurs at Y = sqrt(0.05 * 1.05) - 0.05. Avoid flicker near it.
            return level < (previous == null ? 0.179 : previous ? 0.20 : 0.16);
        }
    
        private void finishSample(int token, double level) {
            reading = false;
            if (token == generation && decor != null && !paused && decor.isAttachedToWindow()) {
                boolean light = level < 0 ? pageHint : preferLightIcons(level, appliedLight);
                boolean changed = appliedLight == null || light != appliedLight;
                Window window = getActivity().getWindow();
                WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decor);
                if (changed) {
                    controller.setAppearanceLightStatusBars(!light);
                    appliedLight = light;
                }
                // The requested appearance alone does not establish that the system applied it.
                Boolean whiteIcons = null;
                if (level >= 0 && level <= 1) {
                    try {
                        whiteIcons = !controller.isAppearanceLightStatusBars();
                    } catch (RuntimeException unavailable) {
                        // Unknown is not a contrast failure.
                    }
                }
                boolean mismatch = Boolean.TRUE.equals(whiteIcons) && level >= 0.20;
                // Splash removal may restore the theme after the first sample.
                // Report the observed conflict, then repair once per mismatch.
                boolean drift = whiteIcons != null && whiteIcons != light;
                if (!changed && drift && !repairAttempted) {
                    controller.setAppearanceLightStatusBars(!light);
                }
                repairAttempted = !changed && drift;
                if (changed || mismatch != whiteOnLight) {
                    whiteOnLight = mismatch;
                    JSObject event = new JSObject();
                    event.put("light", light);
                    event.put("luminance", level);
                    if (whiteIcons != null) event.put("whiteIcons", whiteIcons);
                    notifyListeners("statusBarContrast", event);
                }
            }
            if (again) {
                again = false;
                requestContrast(false);
            }
        }
    }

    private void sample(String name, int token, double level) {
        int start = events;
        last = null;
        if (this instanceof Previous) ((Previous)this).finishSample(token, level);
        else if (this instanceof Reconciled) ((Reconciled)this).finishSample(token, level);
        else ((Reviewed)this).finishSample(token, level);
        String output = getClass().getSimpleName() + "/" + name + " " + writes + " " + (events - start);
        if (last != null) output += " " + last.get("light") + " " + last.get("luminance") + " " + last.get("whiteIcons");
        System.out.println(output);
    }

    private void scenarios() {
        sample("light",9,1);
        white = true;
        sample("drift",9,0.8);
        sample("repeat",9,0.8);
        white = false;
        sample("recover",9,1);
        sample("dark",9,0);
        sample("hysteresis",9,0.19);
        ignoreWrite = true;
        sample("threshold",9,0.20);
        pageHint = true;
        sample("unknown",9,-1);
        readThrows = true;
        sample("unavailable",9,1);
        readThrows = false;
        sample("stale",8,1);
        paused = true;
        sample("paused",9,1);
        paused = false;
        sample("fresh",9,1);
    }

    public static void main(String[] args) {
        StatusContrastSample previous = new Previous(), reviewed = new Reviewed();
        previous.scenarios();
        reviewed.scenarios();
        ((StatusContrastSample)new Reconciled()).scenarios();
    }
}
`;
function nativeAcceptance(source) {
  const versions=new Map([
    ['10b196fa5b42394a6910e63bf95c013e9534a31979e7dfa1269274c26d25b0c3','Previous'],
    ['9db63f8264db5c8a6791077e0944c701936ec51281351f7039955f48de4d9a33','Reviewed'],
    ['d0ff992f0e59e7cd9395198353bfd5ddc73355fa297e82ec982ee2bbcc6cb3e5','Reconciled']
  ]);
  const version=versions.get(contrastKey(source));
  const missing=error=>({ok:false,checks:[],error,needsReview:true});
  if (!version) return missing('原生状态栏方法或通知路径未登记，须独立复审并补齐受控样本');
  const fs=require('node:fs'),path=require('node:path');
  const suffix=process.platform==='win32'?'.exe':'';
  const bins=(process.env.PATH||'').split(path.delimiter);
  if (process.env.JAVA_HOME) bins.push(path.join(process.env.JAVA_HOME,'bin'));
  const bin=bins.find(p=>path.isAbsolute(p) && ['java','javac'].every(name=>fs.existsSync(path.join(p,name+suffix))));
  if (!bin) return missing('缺少 JDK，无法核对原生状态栏行为');
  let dir,file,child;
  try {
    dir=fs.mkdtempSync(path.join(fs.realpathSync(require('node:os').tmpdir()),'tr-statusbar-'));
    const target=path.join(dir,'StatusContrastSample.java');
    fs.writeFileSync(target,STATUS_SAMPLE,{flag:'wx',mode:0o600});
    file=target;
    child=require('node:child_process').spawnSync(path.join(bin,'java'+suffix),
      ['-XX:-UsePerfData','-Xmx64m','--class-path',dir,target],
      {cwd:dir,env:{SystemRoot:process.env.SystemRoot,TEMP:dir,TMP:dir},encoding:'utf8',timeout:15000,maxBuffer:16384,windowsHide:true});
  } catch {
    return missing('原生状态栏固定样本未能执行，须复核隔离和 JDK');
  } finally {
    if (file) fs.unlinkSync(file);
    if (dir) fs.rmdirSync(dir);
  }
  if (child.error || child.status!==0 || child.signal || child.stderr)
    return missing('原生状态栏固定样本缺证、超时或 JDK 不支持源码模式');
  // 每个动作依次观察累计写入次数、该次通知数、目标配色、采样亮度和系统读回。
  const expected={light:'1 1 false 1.0 false',drift:'1 1 false 0.8 true',repeat:'1 0',recover:'1 1 false 1.0 false',
    dark:'2 1 true 0.0 true',hysteresis:'2 0',threshold:'3 1 false 0.2 true',unknown:'4 1 true -1.0 null',
    unavailable:'5 1 false 1.0 null',stale:'5 0',paused:'5 0',fresh:'5 1 false 1.0 true'};
  if (version==='Reconciled') Object.assign(expected,{
    drift:'2 1 false 0.8 true',repeat:'2 1 false 0.8 false',recover:'2 0',
    dark:'3 1 true 0.0 true',hysteresis:'3 0',threshold:'4 1 false 0.2 true',unknown:'5 1 true -1.0 null',
    unavailable:'6 1 false 1.0 null',stale:'6 0',paused:'6 0',fresh:'7 1 false 1.0 true'
  });
  const rows=child.stdout.trim().split(/\r?\n/).filter(s=>s.startsWith(version+'/'));
  const checks=Object.entries(expected).map(([scenario,value],i)=>{
    const prefix=version+'/'+scenario+' ';
    const actual=rows[i]?.startsWith(prefix)?rows[i].slice(prefix.length):'';
    return {probe:'statusBarContrast',scenario,expected:value,actual,ok:actual===value};
  });
  if (rows.length!==checks.length || checks.some(c=>!c.actual)) return missing('原生状态栏采样不全');
  return {ok:checks.every(c=>c.ok),checks};
}

function sampleAcceptance(file,source) {
  const missing=error=>({ok:false,checks:[],error});
  const kind=file===NATIVE?'native':file===BAR?'status':file==='content/js/tenonrailAudioStandby.js'?'standby':'';
  if (!kind || typeof source!=='string' || !source.trim() || source.length>512*1024) return missing('行为样本或产品原件不足');
  if (kind==='native') return nativeAcceptance(source);
  const rows=[];
  if (kind==='status') {
    for (const mode of ['chrome','layer','stack']) {
      const probe=mode==='chrome'?'statusbar.chrome':'statusbar.layer';
      for (const scenario of ['conflict','pale','threshold','hysteresis','light','dark','nativeDark','unknown','legacy','throw','reject']) {
        const failed=scenario==='throw'||scenario==='reject', mismatch=['conflict','pale','threshold','legacy'].includes(scenario);
        const expected={events:failed?[[probe,'icon-apply-failed']]:mismatch?[[probe,'light-bg-white-icons']]:[],
          calls:[scenario==='dark'],errors:failed?[['statusbar.icons',scenario==='throw'?'sync':'async']]:[]};
        rows.push({mode,probe,scenario,expected});
      }
    }
  } else {
    for (const scenario of ['empty','reject','ready','absent']) {
      const reason=scenario==='empty'?'empty-url':scenario==='reject'?'warm-fail':'';
      const expected={events:reason?[['standby.warm',reason]]:[],calls:['ready','reject'].includes(scenario)?[['sample','sample-url']]:[],errors:[]};
      if (scenario!=='absent') expected.state=reason?1:0;
      rows.push({mode:'audio',probe:'standby.warm',scenario,expected});
    }
  }
  const input=JSON.stringify({kind,source,cases:rows.map(r=>[r.mode,r.scenario])});
  const child=require('node:child_process').spawnSync(process.execPath,
    ['--permission','--no-addons','--disable-proto=throw','--disallow-code-generation-from-strings','--max-old-space-size=64',
      '-e',"'use strict';\n"+behaviorFixture.toString()+'\n('+behaviorWorker.toString()+')();'],
    {input,encoding:'utf8',env:{},timeout:5000,maxBuffer:64*1024,windowsHide:true});
  if (child.error || child.status!==0 || child.signal || child.stderr) return missing('隔离采样中断或超时');
  let results;
  try { results=JSON.parse(child.stdout); } catch { return missing('隔离采样无可读回执'); }
  if (!Array.isArray(results)||results.length!==rows.length) return missing('场景实测缺项');
  const checks=rows.map(({probe,mode,scenario,expected},i)=>({probe,scenario:mode==='stack'?'stack.'+scenario:scenario,expected,actual:results[i],
    ok:require('node:util').isDeepStrictEqual(results[i],expected)}));
  return {ok:checks.every(c=>c.ok),checks};
}

// 检查对象由产品和已登记的触发点共同决定，不能根据候选里的探针名选择测试。
const casesByFile = new Map([
  [BAR,['statusbar.chrome','statusbar.layer']],
  [NATIVE,['statusbar.chrome','statusbar.layer']],
  ['content/js/tenonrailAudioStandby.js',['standby.warm']]
]);
function subjects(project,paths) {
  if (project!=='tenonrail') return [];
  return [...new Set(paths.filter(file=>casesByFile.has(file)))].sort();
}

function observe(file,source) {
  const root=require('node:path').resolve(__dirname,'../..');
  const catalog=require('../../scripts/lib/tenonrail-probe-catalog.cjs');
  // 原生事件在 JS 消费端按页面分成播放和浮层两个探针。
  const registered=catalog.catalogNodesForFile(root,file===NATIVE?BAR:file);
  const names=casesByFile.get(file);
  if (!names || !names.every(name=>registered.filter(n=>n.probe===name).length===1))
    throw Error('行为取证缺唯一探针登记 '+file);
  const sample=sampleAcceptance(file,source);
  const digest=require('node:crypto').createHash('sha256').update(source).digest('hex');
  if (sample.needsReview) return {file,digest,ok:false,cases:[],needsReview:true,error:sample.error};
  if (sample.error || !sample.checks.length) throw Error(sample.error || '未执行行为验收');
  // 只允许登记的预期和布尔结果进入机器账。异常实值可能包含意外业务数据。
  const {status}=require('../../scripts/lib/tenonrail-observed-result.cjs');
  const cases=sample.checks.map(({probe,scenario,expected,actual})=>({
    probe,scenario,expected,ok:status(expected,actual)==='passed'
  }));
  return {file,digest,cases,ok:cases.every(c=>c.ok)};
}

function readSubject(file) {
  const pc=require('../../scripts/lib/tenonrail-probe-catalog.cjs');
  const root=require('node:path').resolve(__dirname,'../..');
  return require('node:fs').readFileSync(pc.probeFile(root,file),'utf8').replace(/\r\n/g,'\n');
}
function beforeDraft(project,paths) {
  return subjects(project,paths).map(file=>observe(file,readSubject(file)));
}

// 先从原件确定必须保留的调用，再生成步骤。只读比较，不在此写稿或改产品。
function planDraft(project,paths) {
  const behaviors=beforeDraft(project,paths);
  function check(o) {
    if (!o?.steps?.length) return o;
    const touched=subjects(project,o.steps.map(s=>s.file));
    if (!touched.length) return o;
    const changes=o.steps.map(s=>({file:s.file,before:s.oldText,after:s.delete?'':s.newText}));
    const measured=compare(project,changes,readSubject);
    const lost=[];
    for (const file of touched) {
      const prior=behaviors.find(b=>b.file===file);
      const fact=measured.facts.find(f=>f.behavior===file);
      if (!prior || !fact || prior.digest!==fact.before.digest) {
        lost.push(file+' 原件变化或无法复原拟写内容');
        continue;
      }
      for(const c of prior.cases.filter(c=>c.ok)) {
        if(!fact.after.cases.some(x=>x.probe===c.probe && x.scenario===c.scenario && x.ok &&
           require('node:util').isDeepStrictEqual(x.expected,c.expected))) lost.push(c.probe+' / '+c.scenario);
      }
    }
    const preservation={files:touched,verified:measured.ok && !lost.length,lost};
    if (!lost.length) return {...o,preservation};
    const reason='原有行为未保留或不可核对 '+lost.join('、');
    return {...o,steps:[],landDraft:[],complete:false,pending:true,stepsReady:false,note:reason,
      gaps:[{kind:'behavior-regression',reason}],preservation};
  }
  return {behaviors,check};
}

// 交付前比较完整原件与逐块合成的候选。落刀后同样读取实际父提交和子提交再运行一次。
function compare(project,changes,readBase,readResult) {
  const facts=[],findings=[];
  let needsReview=false;
  for (const file of subjects(project,changes.map(c=>c.file))) {
    try {
      const original=readBase(file).replace(/\r\n/g,'\n');
      let source=original;
      for (const c of changes.filter(c=>c.file===file)) {
        if (!c.before || typeof c.after!=='string' || source.split(c.before).length!==2)
          throw Error('原行为锚缺失或不唯一');
        source=source.replace(c.before,()=>c.after);
      }
      const result=readResult?readResult(file).replace(/\r\n/g,'\n'):source;
      if (result!==source) throw Error('实际落刀与受审候选不同');
      const before=observe(file,original),after=observe(file,result);
      facts.push({behavior:file,before,after});
      if (before.needsReview || after.needsReview) {
        findings.push(file+' 行为证据不足 '+(after.error || before.error));
        needsReview=true;
      }
      for (const c of after.cases) if (!c.ok)
        findings.push(c.probe+' / '+c.scenario+' 预期 '+JSON.stringify(c.expected));
    } catch (error) {
      findings.push(file+' 行为证据不足 '+String(error.message).split('\n')[0].slice(0,120));
    }
  }
  return {ok:!findings.length,facts,findings,...(needsReview?{needsReview:true}:{})};
}

// 只撤掉独立、纯粹删报的块。不能丢弃功能改动，也不能替用户决定有意变更的监测语义。
// 纠偏后仍要重新执行全部场景并重新取得原话双审，不能复用被驳回的意见。
function keepCalls(text,changes,measured) {
  if (/上报|埋点|探针|诊断|告警|监测|日志|采集|隐私|遥测|analytics|telemetry|report|probe/i.test(text)) return;
  const affected=new Set(measured.facts.filter(f=>f.before.ok && !f.after.ok).map(f=>f.behavior));
  if (!affected.size || changes.some(c=>c.file.startsWith('regression/'))) return;
  const kept=changes.filter(c=>{
    if (!affected.has(c.file)) return true;
    const call=/^(?:(?:if\s*\(player\)|else)\s+)?(?:log\.accept\(['"]statusbar\.(?:chrome|layer)['"],\s*info\)|global\.TenonRailCrashLog\.accept\(probe,\s*extra\))\s*;$/;
    const after=c.after.trim();
    if (call.test(c.before.trim())) return !!after && !/^(?:void\s+0;?|(?:void\s+)?['"](?:statusbar\.(?:chrome|layer)|standby\.warm)['"];?)$/.test(after);
    // 合法施工块删除整行时至少还带有上下文。只接受其余字节完全相同的单行删除。
    const lines=c.before.split('\n');
    return !lines.some((line,i)=>call.test(line.trim()) &&
      lines.slice(0,i).concat(lines.slice(i+1)).join('\n')===c.after);
  });
  if (kept.length && kept.length<changes.length && [...affected].every(file=>kept.some(c=>c.file===file))) return kept;
}

module.exports={sampleAcceptance,subjects,beforeDraft,planDraft,compare,keepCalls};

