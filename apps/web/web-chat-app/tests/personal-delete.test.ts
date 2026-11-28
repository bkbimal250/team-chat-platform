import { expect, it } from "vitest";
import { mergeMessageLists } from "@/features/chat/message-utils";
import type { ChatMessage } from "@/features/chat/api";
it("personal deletion survives stale realtime updates without changing history cursors", () => {
  const original = {id:"m",conversation_id:"c",sequence:10,text:"content",status:"ACTIVE"} as ChatMessage;
  const hidden = {...original,text:null,hidden_for_me:true,status:"HIDDEN"};
  const merged = mergeMessageLists([hidden],[original]);
  expect(merged).toEqual([hidden]);
  expect(mergeMessageLists([original],[hidden])).toEqual([hidden]);
});
