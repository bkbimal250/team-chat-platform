"use client";

import { memo, useCallback, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref, type RefObject } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { ChatMessage } from "./api";
import { messageKey } from "./message-utils";

export type MessageHistoryHandle = {
  scrollToMessage: (id: string) => boolean;
  scrollToLatest: () => void;
};

/** Keep scrolling/measurement renders out of the composer and encryption lifecycle. */
export const VirtualMessageHistory = memo(function VirtualMessageHistory({
  messages,
  scroller,
  header,
  children,
  ref,
  initialAtLatest = true,
}: {
  messages: ChatMessage[];
  scroller: RefObject<HTMLDivElement | null>;
  header: ReactNode;
  children: (message: ChatMessage, index: number) => ReactNode;
  ref?: Ref<MessageHistoryHandle>;
  initialAtLatest?: boolean;
}) {
  const headerRef = useRef<HTMLDivElement>(null);
  const [headerSize, setHeaderSize] = useState<{ height: number } | null>(null);
  useLayoutEffect(() => {
    const node = headerRef.current;
    if (!node) return;
    const measure = () => {
      const height = node.getBoundingClientRect().height;
      setHeaderSize((current) => current?.height === height ? current : { height });
    };
    const frame = requestAnimationFrame(measure);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(node);
    return () => { cancelAnimationFrame(frame); observer?.disconnect(); };
  }, []);

  const getItemKey = useCallback((index: number) => messageKey(messages[index]), [messages]);
  const virtualizer = useVirtualizer<HTMLDivElement, HTMLDivElement>({
    count: messages.length,
    getScrollElement: () => scroller.current,
    getItemKey,
    estimateSize: () => 88,
    overscan: 8,
    paddingStart: headerSize?.height ?? 0,
    anchorTo: "end",
    followOnAppend: "auto",
    scrollEndThreshold: 96,
    useAnimationFrameWithResizeObserver: true,
  });

  const positioned = useRef(false);
  useLayoutEffect(() => {
    if (!initialAtLatest || positioned.current || !messages.length || !headerSize) return;
    const frame = requestAnimationFrame(() => {
      virtualizer.scrollToEnd({ behavior: "auto" });
      positioned.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [headerSize, initialAtLatest, messages.length, virtualizer]);

  useImperativeHandle(ref, () => ({
    scrollToMessage(id) {
      const index = messages.findIndex((message) => message.id === id);
      if (index < 0) return false;
      virtualizer.scrollToIndex(index, { align: "center", behavior: "auto" });
      return true;
    },
    scrollToLatest() { virtualizer.scrollToEnd({ behavior: "auto" }); },
  }), [messages, virtualizer]);

  return (
    <div data-virtual-history className="relative w-full" style={{ overflowAnchor: "none", height: virtualizer.getTotalSize() }}>
      <div ref={headerRef} className="flow-root">{header}</div>
      {virtualizer.getVirtualItems().map((item) => (
        <div
          key={item.key}
          ref={virtualizer.measureElement}
          data-index={item.index}
          data-virtual-message-id={messages[item.index].id}
          className="absolute left-0 top-0 flow-root w-full"
          style={{ top: item.start }}
        >
          {children(messages[item.index], item.index)}
        </div>
      ))}
    </div>
  );
});
