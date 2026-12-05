import { describe, expect, test } from "bun:test";
import { createImportDeduper, icsEventToDraft, IMPORT_LIST_LIMIT, parseIcs } from "./ics-import.ts";

const buildIcs = (...events) =>
  [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    ...events.flatMap((event) => ["BEGIN:VEVENT", ...event, "END:VEVENT"]),
    "END:VCALENDAR",
  ].join("\r\n");

describe("ics import", () => {
  test("imports a timed event with a folded location", () => {
    const text = buildIcs([
      "UID:dentist",
      "DTSTART;TZID=America/New_York:20260930T093000",
      "DTEND;TZID=America/New_York:20260930T103000",
      "SUMMARY:Dentist\\, Dr. X",
      "LOCATION:Main\r\n  St",
    ]);
    const events = parseIcs(text);
    expect(events).toHaveLength(1);
    const draft = icsEventToDraft(events[0]);
    expect(draft.title).toBe("09:30 Dentist, Dr. X");
    expect(draft.tags).toEqual(["2026-09-30", "calendar"]);
    expect(draft.contentMarkdown).toBe("Location: Main St");
  });

  test("spreads an all-day event across its days and notes the recurrence", () => {
    const text = buildIcs([
      "UID:conf",
      "DTSTART;VALUE=DATE:20261001",
      "DTEND;VALUE=DATE:20261004",
      "RRULE:FREQ=YEARLY",
      "SUMMARY:Conference",
    ]);
    const draft = icsEventToDraft(parseIcs(text)[0]);
    expect(draft.tags).toEqual(["2026-10-01", "2026-10-02", "2026-10-03", "calendar"]);
    expect(draft.contentMarkdown).toContain("only the first date was imported");
  });

  test("uses a single date tag for an all-day event without DTEND", () => {
    const text = buildIcs(["DTSTART;VALUE=DATE:20261001", "SUMMARY:Holiday"]);
    const draft = icsEventToDraft(parseIcs(text)[0]);
    expect(draft.tags).toEqual(["2026-10-01", "calendar"]);
  });

  test("does not extend a timed event that ends exactly at midnight", () => {
    const text = buildIcs(["DTSTART:20261001T220000", "DTEND:20261002T000000", "SUMMARY:Late show"]);
    const draft = icsEventToDraft(parseIcs(text)[0]);
    expect(draft.tags).toEqual(["2026-10-01", "calendar"]);
  });

  test("caps a very long event at the maximum number of days", () => {
    const text = buildIcs(["DTSTART;VALUE=DATE:20261001", "DTEND;VALUE=DATE:20261111", "SUMMARY:Sabbatical"]);
    const draft = icsEventToDraft(parseIcs(text)[0]);
    expect(draft.tags).toHaveLength(15);
    expect(draft.tags).toEqual([
      "2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04", "2026-10-05",
      "2026-10-06", "2026-10-07", "2026-10-08", "2026-10-09", "2026-10-10",
      "2026-10-11", "2026-10-12", "2026-10-13", "2026-10-14", "calendar",
    ]);
  });

  test("skips an event without a start and titles an untitled one", () => {
    expect(parseIcs(buildIcs(["SUMMARY:Orphan"]))).toHaveLength(0);
    const draft = icsEventToDraft(parseIcs(buildIcs(["DTSTART;VALUE=DATE:20261001"]))[0]);
    expect(draft.title).toContain("(untitled event)");
  });
});

describe("ics import: nested components (#5519)", () => {
  test("an alarm's DESCRIPTION after the event's does not replace it", () => {
    const [event] = parseIcs(buildIcs([
      "DTSTART:20261210T090000",
      "SUMMARY:Standup",
      "DESCRIPTION:Daily team call",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "DESCRIPTION:Reminder",
      "TRIGGER:-PT10M",
      "END:VALARM",
    ]));
    expect(event.description).toBe("Daily team call");
  });

  test("an alarm before the event's DESCRIPTION is ignored, and the event still closes", () => {
    const events = parseIcs(buildIcs(
      ["DTSTART:20261210T090000", "SUMMARY:One", "BEGIN:VALARM", "DESCRIPTION:Reminder", "SUMMARY:Alarm", "END:VALARM", "DESCRIPTION:Real"],
      ["DTSTART:20261211", "SUMMARY:Two"],
    ));
    expect(events.map((event) => [event.summary, event.description])).toEqual([["One", "Real"], ["Two", ""]]);
  });

  test("an alarm with no END:VALARM does not swallow the event's end", () => {
    const events = parseIcs(buildIcs(
      ["DTSTART:20261210T090000", "SUMMARY:One", "BEGIN:VALARM", "DESCRIPTION:Reminder"],
      ["DTSTART:20261211", "SUMMARY:Two"],
    ));
    expect(events.map((event) => event.summary)).toEqual(["One", "Two"]);
  });
});

describe("import deduper (#5519)", () => {
  const draft = (title, tag = "2026-12-10") => ({ title, tags: [tag, "calendar"], contentMarkdown: "" });
  const fakeList = (byTag, nextCursor = null) => {
    const calls = [];
    const listMemos = async ({ tag, limit }) => {
      calls.push({ tag, limit });
      return { memos: (byTag[tag] ?? []).map((title) => ({ title })), nextCursor };
    };
    return { calls, listMemos };
  };

  test("lists each date tag once and skips titles already there", async () => {
    const { calls, listMemos } = fakeList({ "2026-12-10": ["09:00 Standup", null] });
    const deduper = createImportDeduper(listMemos);
    expect(await deduper.isDuplicate(draft("09:00 Standup"))).toBe(true);
    expect(await deduper.isDuplicate(draft("10:00 Review"))).toBe(false);
    expect(await deduper.isDuplicate(draft("Trip", "2026-12-11"))).toBe(false);
    expect(calls).toEqual([{ tag: "2026-12-10", limit: IMPORT_LIST_LIMIT }, { tag: "2026-12-11", limit: IMPORT_LIST_LIMIT }]);
  });

  test("a draft created in this run counts as present for the rest of it", async () => {
    const deduper = createImportDeduper(fakeList({}).listMemos);
    expect(await deduper.isDuplicate(draft("Trip"))).toBe(false);
    await deduper.remember(draft("Trip"));
    expect(await deduper.isDuplicate(draft("Trip"))).toBe(true);
  });

  test("a tag with more notes than one page fails instead of guessing", async () => {
    const deduper = createImportDeduper(fakeList({ "2026-12-10": ["a"] }, "200").listMemos);
    await expect(deduper.isDuplicate(draft("Trip"))).rejects.toThrow("more than 200 notes are tagged 2026-12-10");
  });

  test("prefetch lists each distinct tag once, before any check", async () => {
    const { calls, listMemos } = fakeList({});
    const deduper = createImportDeduper(listMemos);
    await deduper.prefetch([draft("A"), draft("B"), draft("C", "2026-12-11")]);
    expect(calls.map((call) => call.tag)).toEqual(["2026-12-10", "2026-12-11"]);
    expect(await deduper.isDuplicate(draft("A"))).toBe(false);
    expect(calls).toHaveLength(2);
  });
});
