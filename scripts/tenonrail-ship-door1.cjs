'use strict';

/**
 * 发版第一道：冻结旧回归。红则立刻停，不准进整包 local / Gradle / 上传。
 * 规范 §4.2-505。
 */

var two = require('./lib/tenonrail-two-door.cjs');

var door = two.runDoor1();
if (door.ok) {
  process.stdout.write('[OK] 发版门1 冻结回归过\n');
  process.exit(0);
}
two.door1Fails(door).forEach(function (ln) {
  process.stderr.write(ln + '\n');
});
process.stderr.write('第一道门回归未过，禁止继续发版脚本。可以说继续发版须先按回归改产品。\n');
process.exit(1);
