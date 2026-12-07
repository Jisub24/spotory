"use client";

import { createPortal } from "react-dom";
import { Spinner } from "@/components/ui/Spinner";
import type { NearbyPlace } from "@/lib/google/addressPlace";

// 주소 검색 결과에서 보여줄 후보. 이미 기록한 장소면 memoryCount에 기록 수가 들어 있다.
export type PlaceCandidate = NearbyPlace & { memoryCount: number | null };

// 도로명 주소를 골랐을 때, 그 주소에 있는 장소 중 하나를 고르게 하는 하단 시트.
// candidates가 null이면 아직 주변 장소를 찾는 중이다.
export function PlacePickerSheet({
  address,
  candidates,
  onPick,
  onUseAddress,
  onCancel,
}: {
  address: string;
  candidates: PlaceCandidate[] | null;
  onPick: (place: PlaceCandidate) => void;
  onUseAddress: () => void;
  onCancel: () => void;
}) {
  return createPortal(
    <div
      style={{ position: "fixed", top: 0, right: 0, bottom: 0, left: 0 }}
      className="z-50 flex items-end justify-center bg-black/20"
      onClick={onCancel}
    >
      <div
        className="w-full rounded-t-2xl bg-white p-5 pb-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-gray-300" />
        <p className="text-center text-base font-medium">
          이 주소에 있는 장소를 골라주세요
        </p>
        <p className="mt-1 truncate text-center text-sm text-gray-500">{address}</p>

        <div className="mt-4 max-h-[40vh] overflow-y-auto">
          {candidates === null ? (
            <div className="flex items-center justify-center gap-2 py-6 text-sm text-gray-500">
              <Spinner />
              주변 장소를 찾는 중이에요
            </div>
          ) : (
            <ul className="divide-y divide-gray-100">
              {candidates.map((place) => (
                <li key={place.googlePlaceId}>
                  <button
                    type="button"
                    onClick={() => onPick(place)}
                    className="flex w-full items-center justify-between gap-3 py-3 text-left"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">
                        {place.name}
                      </span>
                      {place.address && (
                        <span className="block truncate text-xs text-gray-500">
                          {place.address}
                        </span>
                      )}
                    </span>
                    {place.memoryCount !== null && (
                      <span className="shrink-0 rounded-full bg-primary px-2 py-0.5 text-xs text-black">
                        기록 {place.memoryCount}개
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 rounded-full border border-border-dark py-2.5 text-sm font-medium text-gray-700"
          >
            취소
          </button>
          <button
            type="button"
            onClick={onUseAddress}
            disabled={candidates === null}
            className="flex-1 rounded-full border border-border-dark py-2.5 text-sm font-medium text-gray-700 disabled:opacity-40"
          >
            주소 그대로 기록
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
