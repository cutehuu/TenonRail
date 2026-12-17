'use strict';
/**
 * SLO 告警状态机（纯函数，无 fs、无网络）
 * 值班口径见 docs/鲁班锁-SLO告警与值班口径-2026-10-30.md。
 *
 * 输入是 tenonrail-slo-report.cjs --json 的 checks 数组（id/value/pass），
 * 输出「本次要发的事件」与「下次比较用的状态」。
 * pass=null 表示样本不足、只报不判——不产生告警，但会打断 breach 的连续计数（记为 unjudged）。
 */

function metricKey(check) {
    return String((check && check.id) || '').split(' ')[0];
}

function statusOf(check) {
    if (check.pass === true) return 'ok';
    if (check.pass === false) return 'breach';
    return 'unjudged';
}

function fmtTs(ms) {
    const d = new Date(ms);
    const p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
        ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}

/**
 * @param {Object} prevState  { S3: { status, lastAlertAt } }
 * @param {Array}  checks     [{ id, value, pass }]
 * @param {number} nowMs
 * @param {Object} opts       { repeatHours }
 * @returns {{events: Array, nextState: Object}}
 */
function decide(prevState, checks, nowMs, opts) {
    const repeatMs = ((opts && opts.repeatHours) || 24) * 3600 * 1000;
    const prev = prevState || {};
    const nextState = {};
    const events = [];
    (checks || []).forEach(function (c) {
        const key = metricKey(c);
        if (!key) return;
        const status = statusOf(c);
        const before = prev[key] || null;
        const lastAlertAt = before && before.lastAlertAt ? before.lastAlertAt : 0;
        let kind = null;
        if (status === 'breach') {
            if (!before || before.status !== 'breach') kind = 'new-breach';
            else if (nowMs - lastAlertAt >= repeatMs) kind = 'still-breach';
        } else if (status === 'ok') {
            if (before && before.status === 'breach') kind = 'recovered';
        } else if (status === 'unjudged') {
            if (before && before.status === 'breach' && nowMs - lastAlertAt >= repeatMs) kind = 'stale-breach';
        }
        if (kind) {
            events.push({
                key: key,
                kind: kind,
                title: String(c.id || ''),
                value: String(c.value || ''),
                prev: before ? before.status : null
            });
        }
        nextState[key] = {
            status: status,
            lastAlertAt: (kind === 'new-breach' || kind === 'still-breach' || kind === 'stale-breach') ? nowMs : lastAlertAt
        };
    });
    return { events: events, nextState: nextState };
}

const KIND_LABEL = {
    'new-breach': '越阈',
    'still-breach': '持续越阈',
    'stale-breach': '越阈但判据缺席',
    'recovered': '恢复'
};

function formatEvent(ev, nowMs) {
    return '[' + (KIND_LABEL[ev.kind] || ev.kind) + '] ' + fmtTs(nowMs || Date.now()) + ' ' +
        ev.title + '：' + ev.value +
        (ev.prev && ev.kind === 'new-breach' ? '（此前 ' + ev.prev + '）' : '');
}

module.exports = {
    metricKey: metricKey,
    statusOf: statusOf,
    fmtTs: fmtTs,
    decide: decide,
    formatEvent: formatEvent,
    KIND_LABEL: KIND_LABEL
};
