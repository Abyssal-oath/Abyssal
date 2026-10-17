"use strict";
module.exports = function stream(req, res) {
  return require("../_lib/runtime.js")().api.stream(req, res);
};
