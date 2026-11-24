import { afterEach, describe, expect, it } from "vitest";
import { installLocks, uninstallLocks } from "@/store/transferLock.fake";
import { TRANSFER_LOCK, withTransferLock } from "@/store/transferLock";

afterEach(() => {
  uninstallLocks();
});

describe("withTransferLock", () => {
  it("läuft unter dem exklusiven Lock my-cookbook-transfer, ohne zu warten", async () => {
    const locks = installLocks();
    let heldDuringRun = false;

    const result = await withTransferLock(async () => {
      heldDuringRun = locks.held(TRANSFER_LOCK);
      return 7;
    });

    expect(result).toEqual({ ran: true, value: 7 });
    expect(heldDuringRun).toBe(true);
    expect(locks.requests).toEqual([
      { name: "my-cookbook-transfer", ifAvailable: true },
    ]);
    expect(locks.held(TRANSFER_LOCK)).toBe(false);
  });

  it("anderer Tab hält den Lock: überspringt sofort", async () => {
    const locks = installLocks();
    const release = locks.holdElsewhere(TRANSFER_LOCK);
    let ran = false;

    const result = await withTransferLock(async () => {
      ran = true;
    });

    expect(result).toEqual({ ran: false });
    expect(ran).toBe(false);
    release();
  });

  it("Exception gibt den Lock frei und wird weitergereicht", async () => {
    const locks = installLocks();
    await expect(
      withTransferLock(async () => {
        throw new Error("kaputt");
      }),
    ).rejects.toThrow("kaputt");
    expect(locks.held(TRANSFER_LOCK)).toBe(false);
    expect((await withTransferLock(async () => 1)).ran).toBe(true);
  });

  it("ohne navigator.locks direkt", async () => {
    expect("locks" in navigator && navigator.locks).toBeFalsy();
    expect(await withTransferLock(async () => "x")).toEqual({
      ran: true,
      value: "x",
    });
  });
});
