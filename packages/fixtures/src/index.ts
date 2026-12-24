// Demo data. No personal values: the tracking number comes from .dev.vars.
export interface StudioClass {
  id: string;
  name: string;
  day: string;
  time: string;
  minutes: number;
  instructor: string;
  price: number;
  capacity: number;
  booked: number;
  mine?: boolean;
}

const c = (id: string, name: string, day: string, time: string, instructor: string, price: number, capacity: number, booked: number): StudioClass =>
  ({ id, name, day, time, minutes: 50, instructor, price, capacity, booked });

export const STUDIO_NAME = "Alder Pilates";
export const WATCHED_CLASS = "thu-1900-reformer";

export const studioClasses = (): StudioClass[] => [
  c("mon-0730-mat", "Mat pilates", "Monday", "7:30 am", "Ines", 24, 14, 9),
  c("mon-1800-reformer", "Reformer pilates", "Monday", "6:00 pm", "Theo", 32, 10, 10),
  c("tue-1200-mat", "Mat pilates", "Tuesday", "12:00 pm", "Ines", 24, 14, 6),
  c("tue-1900-tower", "Tower pilates", "Tuesday", "7:00 pm", "Priya", 34, 8, 7),
  c("wed-0730-reformer", "Reformer pilates", "Wednesday", "7:30 am", "Theo", 32, 10, 8),
  c("wed-1815-mat", "Mat pilates", "Wednesday", "6:15 pm", "Ines", 24, 14, 11),
  c("thu-1200-mat", "Mat pilates", "Thursday", "12:00 pm", "Priya", 24, 14, 5),
  c(WATCHED_CLASS, "Reformer pilates", "Thursday", "7:00 pm", "Priya", 32, 10, 10),
  c("thu-2015-mat", "Mat pilates", "Thursday", "8:15 pm", "Ines", 24, 14, 10),
  c("fri-0730-reformer", "Reformer pilates", "Friday", "7:30 am", "Theo", 32, 10, 9),
  c("fri-1730-tower", "Tower pilates", "Friday", "5:30 pm", "Priya", 34, 8, 8),
  c("sat-1000-reformer", "Reformer pilates", "Saturday", "10:00 am", "Theo", 32, 10, 7),
];

/** The mock carrier's one parcel, used until the real UPS page is configured and reachable. */
export const CARRIER_NAME = "Parcelway";
export const MOCK_TRACKING_NUMBER = "PW48210077315";
export const mockParcel = {
  number: MOCK_TRACKING_NUMBER,
  status: "Delivered",
  deliveredAt: "Thursday, December 3 at 2:14 pm",
  location: "Front door",
  events: [
    { time: "Thu, Dec 3, 2:14 pm", label: "Delivered, front door", place: "Oakland, CA" },
    { time: "Thu, Dec 3, 8:02 am", label: "Out for delivery", place: "Oakland, CA" },
    { time: "Wed, Dec 2, 9:41 pm", label: "Arrived at facility", place: "San Leandro, CA" },
    { time: "Tue, Dec 1, 6:20 pm", label: "Departed facility", place: "Reno, NV" },
    { time: "Mon, Nov 30, 11:05 am", label: "Picked up", place: "Salt Lake City, UT" },
  ],
};

/** Followed channel; change it on the connections page. */
export const DEFAULT_CHANNEL = { id: "UCBJycsmduvYEL83R_U4JriQ", name: "Marques Brownlee" };

/** Offered after the followed channel's newest, in this order. The ID is the part after watch?v= in the link. Titles and lengths are read from YouTube. */
export const PICKED_VIDEOS = [
  { videoId: "QGIY1frbVik", by: "Mrwhosetheboss" },
  { videoId: "sPGzM3ktJVE", by: "Fireship" },
  { videoId: "cDvkGrQkSs4", by: "xQc" },
];

/** Shown until Notion is connected, so there's something to read. */
export const SAMPLE_PAPERS = [
  { title: "Attention Is All You Need", url: "https://arxiv.org/abs/1706.03762" },
  { title: "ReAct: Synergizing Reasoning and Acting in Language Models", url: "https://arxiv.org/abs/2210.03629" },
  { title: "Toolformer: Language Models Can Teach Themselves to Use Tools", url: "https://arxiv.org/abs/2302.04761" },
  { title: "Language Models are Few-Shot Learners", url: "https://arxiv.org/abs/2005.14165" },
  { title: "Deep Residual Learning for Image Recognition", url: "https://arxiv.org/abs/1512.03385" },
];
