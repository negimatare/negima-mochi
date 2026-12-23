import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../src/api/returns";
import { useReturnsStore } from "../src/stores/returns";
import type { ReturnRequest } from "../src/types";

vi.mock("../src/api/returns");

const entry = (id: number, status: ReturnRequest["status"] = "requested") => ({ id, status, items: [] }) as unknown as ReturnRequest;

describe("returns store", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.resetAllMocks();
  });

  it("appends each page it loads", async () => {
    const store = useReturnsStore();
    vi.mocked(api.listReturns)
      .mockResolvedValueOnce({ returns: [entry(3), entry(2)], meta: { page: 1, per_page: 2, total: 3 } })
      .mockResolvedValueOnce({ returns: [entry(1)], meta: { page: 2, per_page: 2, total: 3 } });

    await store.filter(undefined);
    expect(store.hasMore).toBe(true);
    await store.loadMore();

    expect(store.returns.map((item) => item.id)).toEqual([3, 2, 1]);
    expect(store.hasMore).toBe(false);
  });

  it("starts over when the filter changes", async () => {
    const store = useReturnsStore();
    vi.mocked(api.listReturns).mockResolvedValue({ returns: [entry(5, "approved")], meta: { page: 1, per_page: 20, total: 1 } });

    await store.filter(undefined);
    await store.filter("approved");

    expect(api.listReturns).toHaveBeenLastCalledWith(expect.any(Number), { status: "approved" });
    expect(store.returns.map((item) => item.id)).toEqual([5]);
  });

  it("leaves a new return out of a filter it does not match", async () => {
    const store = useReturnsStore();
    vi.mocked(api.listReturns).mockResolvedValue({ returns: [entry(1, "approved")], meta: { page: 1, per_page: 20, total: 1 } });
    vi.mocked(api.createReturn).mockResolvedValue(entry(9, "requested"));
    await store.filter("approved");

    await store.submit({ order_id: 4, reason: "damaged", refund_method: "store_credit", note: "", items: [] });

    expect(store.returns.map((item) => item.id)).toEqual([1]);
    expect(store.total).toBe(1);
  });

  it("keeps the page when a load fails, so Show more retries it", async () => {
    const store = useReturnsStore();
    vi.mocked(api.listReturns).mockRejectedValue(new Error("offline"));

    await store.filter(undefined);

    expect(store.error).toBe("offline");
    expect(store.page).toBe(1);
  });

  it("puts a new return first in the unfiltered list", async () => {
    const store = useReturnsStore();
    vi.mocked(api.listReturns).mockResolvedValue({ returns: [entry(1)], meta: { page: 1, per_page: 20, total: 1 } });
    vi.mocked(api.createReturn).mockResolvedValue(entry(9));
    await store.filter(undefined);

    await store.submit({ order_id: 4, reason: "damaged", refund_method: "store_credit", note: "", items: [] });

    expect(store.returns.map((item) => item.id)).toEqual([9, 1]);
    expect(store.total).toBe(2);
  });

  it("replaces a cancelled return in place", async () => {
    const store = useReturnsStore();
    vi.mocked(api.listReturns).mockResolvedValue({ returns: [entry(2), entry(1)], meta: { page: 1, per_page: 20, total: 2 } });
    vi.mocked(api.cancelReturn).mockResolvedValue(entry(1, "cancelled"));
    await store.filter(undefined);

    await store.cancel(1);

    expect(store.returns.map((item) => [item.id, item.status])).toEqual([[2, "requested"], [1, "cancelled"]]);
  });

  it("adds a return it fetches by ID when it is not listed yet", async () => {
    const store = useReturnsStore();
    vi.mocked(api.getReturn).mockResolvedValue(entry(12, "approved"));

    const found = await store.fetchReturn(12);

    expect(found.id).toBe(12);
    expect(store.byId(12)?.status).toBe("approved");
  });

  it("drops the answer of a load that a filter change overtook", async () => {
    const store = useReturnsStore();
    let answerFirst: (value: Awaited<ReturnType<typeof api.listReturns>>) => void = () => {};
    vi.mocked(api.listReturns)
      .mockImplementationOnce(() => new Promise((resolve) => (answerFirst = resolve)))
      .mockResolvedValueOnce({ returns: [entry(5, "approved")], meta: { page: 1, per_page: 20, total: 1 } });

    const first = store.filter(undefined);
    await store.filter("approved");
    answerFirst({ returns: [entry(1), entry(2)], meta: { page: 1, per_page: 20, total: 2 } });
    await first;

    expect(store.returns.map((item) => item.id)).toEqual([5]);
    expect(store.total).toBe(1);
    expect(store.loading).toBe(false);
  });
});
