'use strict';

// 样式源码的判据按“同一选择器、同一条件、同一属性”比较。这里不模拟浏览器级联，
// 不把相邻组件、注释、字符串、动画帧或另一条 @media 中的值拼成一条证据。
function parse(css) {
  const rules=[],stack=[];
  let part='', depth=0, quote='';
  const normalize=s=>s.trim().replace(/\s+/g,' ');
  for (let i=0;i<css.length;i++) {
    const ch=css[i];
    if (ch==='\\') { part+=css.slice(i,i+2);i++;continue; }
    if (quote) { part+=ch;if (ch===quote) quote='';continue; }
    if (ch==='"' || ch==="'") { quote=ch;part+=ch;continue; }
    if (ch==='/' && css[i+1]==='*') {
      const end=css.indexOf('*/',i+2);
      if (end<0) throw Error('样式注释没有闭合');
      i=end+1;continue;
    }
    if (ch==='(' || ch==='[') depth++;
    if (ch===')' || ch===']') depth--;
    if (depth || !'{};'.includes(ch)) { part+=ch;continue; }
    const token=normalize(part);
    part='';
    const parent=stack.at(-1);
    if (ch==='{') {
      if (parent?.skip || /^@(?!media\b|supports\b|layer\b|container\b|scope\b)/i.test(token)) stack.push({skip:true});
      else if (token.startsWith('@')) {
        const group={condition:(parent?.condition||'')+token+'\n'};
        // CSS 嵌套条件中的直接声明仍属于上级元件，不能在 @media 层丢失目标。
        if (parent?.selectors) {
          group.selectors=parent.selectors;
          group.declarations=[];
          rules.push(group);
        }
        stack.push(group);
      }
      else {
        const rule={selectors:splitSelectors(token),condition:parent?.condition||'',declarations:[]};
        stack.push(rule);
        rules.push(rule);
      }
    } else {
      const m=/^([-\w]+)\s*:\s*(.+)$/.exec(token);
      if (m && parent?.declarations) {
        const important=/\s*!important\s*$/i;
        parent.declarations.push({key:m[1].startsWith('--')?m[1]:m[1].toLowerCase(),
          value:m[2].replace(important,''),important:important.test(m[2])});
      }
      if (ch==='}') stack.pop();
    }
  }
  return rules;
}

function splitSelectors(text) {
  const result=[];
  let start=0,depth=0,quote='';
  for (let i=0;i<text.length;i++) {
    const c=text[i];
    if (c==='\\') { i++;continue; }
    if (quote) { if (c===quote) quote='';continue; }
    if (c==='"' || c==="'") quote=c;
    else if (c==='(' || c==='[') depth++;
    else if (c===')' || c===']') depth--;
    else if (!depth && c===',') { result.push(text.slice(start,i).trim());start=i+1; }
  }
  result.push(text.slice(start).trim());
  return result.filter(Boolean);
}

function match(value,want) {
  if (typeof want==='function') return want(value);
  if (want instanceof RegExp) return want.test(value);
  return value===want;
}

const cache=new Map();
function cssRules(css) {
  if (typeof css!=='string') throw Error('缺样式源码');
  if (cache.has(css)) return cache.get(css);
  const rules=parse(css);
  // 原声明逐条可查，用于禁止项；同名选择器的正向值按条件分别取最后一次有效声明。
  const groups=new Map();
  for (const {selectors,condition,declarations} of rules) for (const selector of selectors) {
    const id=condition+selector;
    if (!groups.has(id)) groups.set(id,{selector,condition,props:new Map()});
    const props=groups.get(id).props;
    for (const d of declarations) {
      if (!props.get(d.key)?.important || d.important) props.set(d.key,d);
    }
  }
  const api={
    has(selector,expected={},condition,important) {
      for (const g of groups.values()) {
        if (!match(g.selector,selector) || (condition!==undefined && !match(g.condition,condition))) continue;
        if (Object.entries(expected).every(([k,v])=>g.props.has(k)
            && (important===undefined || g.props.get(k).important===important)
            && match(g.props.get(k).value,v))) return true;
      }
      return false;
    },
    values(selector,property,important) {
      return rules.filter(r=>r.selectors.some(s=>match(s,selector)))
        .flatMap(r=>r.declarations.filter(d=>match(d.key,property) && (important===undefined || d.important===important)).map(d=>d.value));
    },
    any(selector,property,want,important) {
      return api.values(selector,property,important).some(value=>match(value,want));
    }
  };
  if (cache.size>=8) cache.delete(cache.keys().next().value);
  cache.set(css,api);
  return api;
}

// 禁项允许在已有选择器前增加祖先、在组件自身增加类或状态。
// 保留最后受影响的元素，不能借子节点、同名前缀、:not() 或伪元素的声明作证。
// 正向 has() 仍只认点名规则，避免子状态或另一主题给默认状态代签。
function scope(target) {
  const tokens=compound=>compound.match(/::[\w-]+|:root|[.#]?[\w-]+/g)||[];
  const wanted=target.split(/\s+/).map(tokens);
  const same=(part,required)=>required.every(t=>part.includes(t)) &&
    part.filter(t=>t.startsWith('::')).every(t=>required.includes(t));
  return selector=>{
    if (selector===target) return true;
    const clean=selector.replace(/\[[^\]]*\]/g,'*')
      .replace(/:(?:not|has|nth-child)\([^()]*\)/g,'*')
      .replace(/:(?:where|is)\(([^()]+)\)/g,(_,s)=>s.replace(/,\s*/g,''))
      .replace(/(^|[^:]):(before|after)\b/g,'$1::$2')
      .replace(/(^|[^:]):(?!:|root\b)[\w-]+(?:\([^()]*\))?/g,'$1*');
    const parts=clean.split(/[+~]/).at(-1).trim().split(/[\s>]+/).map(tokens);
    let at=parts.length-1;
    if (!same(parts[at--],wanted.at(-1))) return false;
    for (let i=wanted.length-2;i>=0;i--) {
      while (at>=0 && !same(parts[at],wanted[i])) at--;
      if (at--<0) return false;
    }
    return true;
  };
}

cssRules.scope=scope;
module.exports=cssRules;
