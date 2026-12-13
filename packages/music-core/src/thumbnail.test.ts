import { bestThumbnail, thumbnailForWidth } from "./index";

const yt = (w: number, h: number) => ({
  url: `https://i.ytimg.com/vi/x/${w}.jpg`,
  width: w,
  height: h,
});
const frames = [yt(120, 90), yt(320, 180), yt(480, 360), yt(1280, 720)];

test("a list row gets the smallest YouTube frame that covers it, not the 1280 one", () => {
  expect(bestThumbnail(frames, 300)).toBe("https://i.ytimg.com/vi/x/480.jpg");
  expect(bestThumbnail(frames, 150)).toBe("https://i.ytimg.com/vi/x/320.jpg");
});

test("without a size, or when nothing covers it, the largest frame", () => {
  expect(bestThumbnail(frames)).toBe("https://i.ytimg.com/vi/x/1280.jpg");
  expect(bestThumbnail(frames, 1200)).toBe("https://i.ytimg.com/vi/x/1280.jpg");
});

test("googleusercontent covers are resized in the URL", () => {
  const g = [
    {
      url: "https://lh3.googleusercontent.com/a=w60-h60-l90-rj",
      width: 60,
      height: 60,
    },
  ];
  expect(bestThumbnail(g, 300)).toBe(
    "https://lh3.googleusercontent.com/a=w300-h300-l90-rj",
  );
});

test("thumbnailForWidth takes the narrowest frame at least as wide as the box", () => {
  const frames = [
    { url: "a", width: 336, height: 188 },
    { url: "b", width: 720, height: 404 },
    { url: "c", width: 1280, height: 720 },
  ];
  expect(thumbnailForWidth(frames, 700)).toBe("b");
  expect(thumbnailForWidth(frames, 2000)).toBe("c");
});
