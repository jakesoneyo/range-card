/** mapUiStore 히트맵 페이즈 상태 검증. */
import { describe, expect, it } from "vitest";
import { useMapUiStore } from "../stores/mapUiStore";

describe("mapUiStore zonePhase", () => {
  it("setZonePhase는 1..maxPhase로 clamp", () => {
    useMapUiStore.getState().setZonePhase(9, 6);
    expect(useMapUiStore.getState().zonePhase).toBe(6);
    useMapUiStore.getState().setZonePhase(0, 6);
    expect(useMapUiStore.getState().zonePhase).toBe(1);
  });
});
