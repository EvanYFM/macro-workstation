import Workbench from "./workbench";
import latest from "../public/data/latest.json";
import historyIndex from "../public/data/history/index.json";
import history0202 from "../public/data/history/2026-07-02.json";
import history0206 from "../public/data/history/2026-07-06.json";
import history0209 from "../public/data/history/2026-07-09.json";
import history0213 from "../public/data/history/2026-07-13.json";
import history0216 from "../public/data/history/2026-07-16.json";

export default function Home() {
  const history = {
    "2026-07-02": history0202,
    "2026-07-06": history0206,
    "2026-07-09": history0209,
    "2026-07-13": history0213,
    "2026-07-16": history0216,
  };

  return <Workbench snapshot={latest} historyIndex={historyIndex} history={history} />;
}
