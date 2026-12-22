import { serveGuestService } from "virtax";
import { existsSync } from "node:fs";
let state = { last: "init", stage: "boot", seq: 0 };
await serveGuestService(
  {
    init: async () => {},
    hook: async ({ moment }) => {
      state = {
        last: moment,
        stage: existsSync("/experiment/P50")
          ? "P50"
          : existsSync("/experiment/P0")
            ? "P0"
            : "boot",
        seq: state.seq + 1,
      };
    },
  },
  {
    methods: {
      "/forkline.Recorder/Status": async () =>
        Buffer.from(JSON.stringify(state)),
    },
  },
);
