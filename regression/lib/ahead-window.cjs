'use strict';

function aheadPair(js, java) {
  var a = (String(js).match(/AHEAD_DEPTH\s*=\s*(\d+)/) || [])[1] || '';
  var b = (String(java).match(/MAX_AHEAD\s*=\s*(\d+)/) || [])[1] || '';
  return a !== '' && a === b;
}

module.exports = { aheadPair: aheadPair };
