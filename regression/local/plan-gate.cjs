'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const script = path.join(root, 'scripts', 'tenonrail-plan-gate.cjs');
  const rule = path.join(root, '.cursor', 'rules', 'plan-gate.mdc');
  pass('tenonrail-plan-gate.cjs exists', fs.existsSync(script));
  pass('plan-gate rule exists', fs.existsSync(rule));
  const ruleTxt = fs.existsSync(rule) ? fs.readFileSync(rule, 'utf8') : '';
  pass('plan-gate is alwaysApply', /alwaysApply:\s*true/.test(ruleTxt));
  pass('rule requires --text then --check', /tenonrail-plan-gate\.cjs --text/.test(ruleTxt) && /--check/.test(ruleTxt));
  pass('rule requires 严格把关', /严格把关/.test(ruleTxt));
  pass('rule requires knife risk', /风险与降低/.test(ruleTxt) || /各刀风险/.test(ruleTxt));
  pass('rule ship-fail then evolve gate', /发版闸红/.test(ruleTxt) && /进化质检/.test(ruleTxt) && /当轮连贯/.test(ruleTxt) && /熔断/.test(ruleTxt));
  pass('rule pre-ship probes', /发版前补监测/.test(ruleTxt));
  pass('rule bug then plan and qa hole', /方案漏洞/.test(ruleTxt) && /该补闸就当轮补/.test(ruleTxt));
  pass('rule new php DEPLOY_FILES', /DEPLOY_FILES/.test(ruleTxt));
  pass('rule requires domains+local', /prophecy\.md/.test(ruleTxt) && /contracts\.json/.test(ruleTxt) && /run\.cjs/.test(ruleTxt));
  pass('rule points to 实施方案标准规范', /实施方案标准规范/.test(ruleTxt));
  const stdPath = path.join(root, 'docs', '鲁班锁-实施方案标准规范.md');
  pass('标准规范 md exists', fs.existsSync(stdPath));
  const stdMd = fs.existsSync(stdPath) ? fs.readFileSync(stdPath, 'utf8') : '';
  pass('标准 旧接口不等于已上线', /旧接口不等于已上线/.test(stdMd));
  pass('标准 回人正文必须出现这两段', /回人正文必须出现这两段/.test(stdMd));
  pass('标准 发版被拦回人须判合理', /拦得合理/.test(stdMd) && /当轮连贯/.test(stdMd) && /熔断/.test(stdMd));
  pass('标准 默认开工单', /默认开工单/.test(stdMd));
  pass('标准 UI 几何探针', /界面几何探针/.test(stdMd) && /ui-miss/.test(stdMd));
  pass('标准 ㉘ 每条两枝函数名', /每一条点名句两枝都要函数名/.test(stdMd));
  pass('标准 结算在开层后', /开层\/揭页/.test(stdMd) && /层字段不得互斥/.test(stdMd));
  pass('标准 漏风险根因 §4.2', /认错主人函数/.test(stdMd) && /认错闸怎样才绿/.test(stdMd) && /同一条链只写一头/.test(stdMd));
  pass('标准 闸边界 §4.3', /闸能拦住什么/.test(stdMd) && /不能声称没有漏洞/.test(stdMd));
  pass('标准 行业漏项 §3.1', /## 3\.1 行业方案还漏什么/.test(stdMd) && /回滚与旧壳/.test(stdMd) && /行号必须落在文件内/.test(stdMd));
  pass('rule 闸不能确保没有漏洞', /闸不能确保没有漏洞/.test(ruleTxt));
  pass('rule 行号落在文件内', /行号必须落在文件内/.test(ruleTxt));
  pass('rule §4.2 认错主人', /认错主人函数/.test(ruleTxt));
  pass('rule 发版质检 ship-spec-lock', /ship-spec-lock/.test(ruleTxt));
  pass('rule 质检病毒库持续成长', /病毒库/.test(ruleTxt) && /持续成长/.test(ruleTxt));
  pass('rule 论证与只改不发版', /论证/.test(ruleTxt) && /只改不发版/.test(ruleTxt) && /最后一轮/.test(ruleTxt));
  pass('标准 质检杀毒模型', /杀毒/.test(stdMd) && /病毒库/.test(stdMd) && /持续成长/.test(stdMd));
  pass('标准 §4.2-40 病毒库', /只拓宽方案标准、不升级病毒库/.test(stdMd));
  pass('标准 §4.2-41 不问 APK', /问人打 APK/.test(stdMd) && /只改不发版/.test(stdMd));
  pass('标准 §4.2-42 论证', /方案无论证就开刀/.test(stdMd) && /独立节「论证」/.test(stdMd));
  pass('标准 §4.2-43 改完 bug', /改完 bug 不写回规范/.test(stdMd) && /改完产品 bug/.test(stdMd));
  pass('rule 改完 bug 写回病毒库', /改完产品 bug/.test(ruleTxt) && /病毒库/.test(ruleTxt));
  pass('rule Q-ADD 改码规范', /Q-ADD/.test(ruleTxt) && /改码规范/.test(ruleTxt));
  const gateSrc = fs.existsSync(script) ? fs.readFileSync(script, 'utf8') : '';
  pass('tenonrail-plan-gate checkPreShipStrict', /function checkPreShipStrict/.test(gateSrc) && /病毒库/.test(gateSrc));
  pass('tenonrail-plan-gate checkArgue', /function checkArgue/.test(gateSrc) && /needsArgue/.test(gateSrc));

  const self = spawnSync(process.execPath, [script, '--self-test'], { encoding: 'utf8', cwd: root });
  pass('tenonrail-plan-gate --self-test', self.status === 0);
  if (self.status !== 0) {
    lines.push((self.stderr || self.stdout || '').trim());
  }

  const boot = fs.readFileSync(path.join(root, 'scripts', 'tenonrail-agent-boot.cjs'), 'utf8');
  pass('agent-boot mentions plan-gate', /tenonrail-plan-gate\.cjs/.test(boot));

  const runSrc = fs.readFileSync(path.join(root, 'regression', 'run.cjs'), 'utf8');
  pass('run.cjs loads local/plan-gate', /local\/plan-gate\.cjs/.test(runSrc));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/plan-gate', run };
