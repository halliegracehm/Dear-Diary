// The newest podcast episode, read from halliewho.com (the site rebuilds this file whenever an episode is added).
export default async function handler(req, res) {
  try {
    const r = await fetch("https://halliewho.com/latest-episode.json", { headers: { Accept: "application/json" } });
    if (!r.ok) return res.status(204).end();
    const e = await r.json();
    res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
    return res.status(200).json({ title: e.title, date: e.date, desc: e.desc, question: e.question, url: e.url });
  } catch {
    return res.status(204).end();
  }
}
