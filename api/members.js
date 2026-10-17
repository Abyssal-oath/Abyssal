"use strict";
module.exports = function members(req, res) {
  return require("../_lib/runtime.js")().api.members(req, res);
};
