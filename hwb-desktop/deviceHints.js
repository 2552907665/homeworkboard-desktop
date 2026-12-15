'use strict';

/**
 * 设备能力修正
 *
 * 背景：Chromium 在桌面端一律把 navigator.deviceMemory 报成 32（规范上限），
 * 导致前端里 `deviceMemory <= 4` 的低配降级逻辑在 Electron 里永远不触发。
 *
 * 这里在主进程读取真实物理内存，并在 HTML 的 <head> 最前面注入一段脚本，
 * 用真实值覆写 navigator.deviceMemory。业务脚本读到的是修正后的值。
 *
 * 目标客户机：i5-12 代 / 核显 / 8GB —— 按低配处理。
 */

const os = require('node:os');

// 真实物理内存（GB，向下取整）
const totalMemGB = Math.max(1, Math.round(os.totalmem() / (1024 ** 3)));

// 规范的最大值是 8，浏览器不会报更高
const reportedGB = Math.min(8, totalMemGB);

/**
 * 注入脚本：只覆写 navigator.deviceMemory。
 * 注：CPU 核数无需注入——Electron 不会伪造 navigator.hardwareConcurrency，
 * 前端直接用原生值即可(history3d.js 里 `hardwareConcurrency <= 2` 判断是生效的)。
 */
const INJECT = `
(function(){
  try {
    var realMem = ${reportedGB};
    // 同时覆盖原型与实例，确保任何读法都拿到真实值
    try {
      Object.defineProperty(Navigator.prototype, 'deviceMemory', {
        get: function(){ return realMem; },
        configurable: true
      });
    } catch(e) {}
    try {
      Object.defineProperty(navigator, 'deviceMemory', {
        get: function(){ return realMem; },
        configurable: true
      });
    } catch(e) {}
  } catch(e) {}
})();
`;

module.exports = { INJECT, totalMemGB, reportedGB };
