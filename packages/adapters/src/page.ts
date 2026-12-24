// Runs in every hidden page before the page's own scripts, and adds tools to the ones we know.
import ports from "../../../ports.json";
import { adapterFor } from "./match.ts";
import { carrier } from "./entries/carrier.ts";
import { ups } from "./entries/ups.ts";
import { youtubeChannel } from "./entries/youtube-channel.ts";
import { youtubeWatch } from "./entries/youtube-watch.ts";

const start = { ups, "youtube-watch": youtubeWatch, "youtube-channel": youtubeChannel, carrier };
const name = window.top === window && adapterFor(location, `localhost:${ports.carrier}`);
if (name) start[name]();
