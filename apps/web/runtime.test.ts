import {test} from "node:test";
import assert from "node:assert/strict";
import {matchRuntime} from "./runtime.ts";
test("runtime verification rejects substituted tokens and inconsistent immutable reads",()=>{
  const token={runtime:"0x602a",immutables:{}};
  assert.ok(matchRuntime("0x602A",token));
  assert.ok(!matchRuntime("0x602b",token));
  assert.ok(!matchRuntime("0x",token));
  const vault={runtime:"0x60006000",immutables:{a:[{start:1,length:1},{start:3,length:1}]}};
  assert.ok(matchRuntime("0x60ff60ff",vault));
  assert.ok(!matchRuntime("0x60ff60fa",vault));
  assert.ok(!matchRuntime("0x61ff60ff",vault));
});
