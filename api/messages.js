"use strict";
module.exports = function messages(req, res) {
  var api = require("../_lib/runtime.js")().api;
  return req.method === "POST" ? api.messagesPost(req, res) : api.messagesGet(req, res);
};
