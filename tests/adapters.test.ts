// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import carrier from "../sites/carrier/src/index.ts";
import { readCarrier, readChapters, readUps } from "@tabless/adapters";
import { adapterFor } from "../packages/adapters/src/match.ts";
import { linkWindowEvents } from "../packages/adapters/src/runtime.ts";
import { MOCK_TRACKING_NUMBER } from "@tabless/fixtures";

const doc = (html: string) => new DOMParser().parseFromString(html, "text/html");

describe("Parcelway", () => {
  const load = async (n: string) => doc(await (await (carrier as any).fetch(new Request(`http://localhost/track?number=${n}`))).text());
  it("reads the page the site really serves", async () => {
    const r = readCarrier(await load(MOCK_TRACKING_NUMBER));
    expect(r).toMatchObject({ status: "Delivered", location: "Front door" });
    expect(r.events[0]).toEqual({ time: "Thu, Dec 3, 2:14 pm", label: "Delivered, front door", place: "Oakland, CA" });
  });
  it("reports an unknown number", async () => { const d = await load("x"); expect(() => readCarrier(d)).toThrow("couldn't find"); });
});

// Hand-written to the shape UPS uses, not a saved page: see "Known limits" in the README.
describe("UPS", () => {
  const page = (body: string) => doc(`<main>${body}</main>`);
  it("reads status, date, place and scans", () => {
    const r = readUps(page(`<h1>Track</h1><h2 id="stApp_txtPackageStatus">Delivered</h2><p>Delivered On Thursday, December 03 at 2:14 P.M.</p><p>Left At: Front Door Received By</p>
      <table><tr><th>Date</th><th>Location</th></tr><tr><td>12/03/2026, 2:14 P.M.</td><td>Delivered</td><td>Oakland, CA, United States</td></tr><tr><td>12/03/2026, 8:02 A.M.</td><td>Out For Delivery Today</td><td>Oakland, CA, United States</td></tr></table>`));
    expect(r).toMatchObject({ status: "Delivered", deliveredAt: "Thursday, December 03 at 2:14 P.M.", location: "Front Door" });
    expect(r!.events).toHaveLength(2);
    expect(r!.events[1]).toMatchObject({ label: "Out For Delivery Today", time: "12/03/2026, 8:02 A.M." });
  });
  it("waits while the app is loading", () => expect(readUps(page("<h1>Track</h1><p>Loading</p>"))).toBeNull());
  it("reports a blocked page and an unknown number", () => {
    expect(() => readUps(page("<h1>Access Denied</h1>"))).toThrow("blocked");
    expect(() => readUps(page("<p>UPS could not locate the shipment details for your request.</p>"))).toThrow("recognise");
  });
});

describe("YouTube", () => {
  it("reads chapters from page data, or from the description", () => {
    const data = { a: [{ chapterRenderer: { title: { simpleText: "Battery" }, timeRangeStartMillis: 65000 } }, { chapterRenderer: { title: { simpleText: "Intro" }, timeRangeStartMillis: 0 } }] };
    expect(readChapters(data, {})).toEqual([{ title: "Intro", seconds: 0 }, { title: "Battery", seconds: 65 }]);
    expect(readChapters({}, { videoDetails: { shortDescription: "Hi\n0:00 Intro\n(1:02:03) - End" } })).toEqual([{ title: "Intro", seconds: 0 }, { title: "End", seconds: 3723 }]);
  });
});

describe("YouTube's event aliases", () => {
  it("reach the window's own methods, and leave existing ones alone", () => {
    const target = new EventTarget() as any;
    const kept = () => {};
    target.__shady_native_dispatchEvent = kept;
    linkWindowEvents(target);
    let heard = 0;
    target.__shady_native_addEventListener("x", () => heard++);
    target.dispatchEvent(new Event("x"));
    expect(heard).toBe(1);
    expect(target.__shady_native_dispatchEvent).toBe(kept);
  });
});

describe("which page gets which tools", () => {
  const at = (url: string) => adapterFor(new URL(url), "localhost:8793");
  it("matches the pages we know, by their exact host", () => {
    expect(["https://www.youtube.com/watch?v=x", "https://www.youtube.com/@name/videos", "https://www.youtube.com/channel/UC/videos", "https://www.ups.com/track?loc=en_US", "http://localhost:8793/track?number=x"].map(at))
      .toEqual(["youtube-watch", "youtube-channel", "youtube-channel", "ups", "carrier"]);
    expect(["https://www.youtube.com/", "https://consent.youtube.com/watch", "https://www.youtube.com.evil.test/watch", "http://localhost:8791/track", "https://x.com/watch"].map(at)).toEqual([null, null, null, null, null]);
  });
});
