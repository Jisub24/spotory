"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { PlacePickerSheet, type PlaceCandidate } from "@/components/map/PlacePickerSheet";
import { MARK_COLOR } from "@/lib/theme";
import { hasFinalConsonant } from "@/lib/format/hangul";
import {
  findPlacesNear,
  isAddressPlace,
  isSameAddress,
  shortAddress,
  type NearbyPlace,
} from "@/lib/google/addressPlace";
import type { Place } from "@/types/domain";

type PendingPlace = {
  name: string;
  lat: number;
  lng: number;
  googlePlaceId: string;
};

// 도로명 주소를 골랐을 때 띄우는 장소 목록. candidates가 null이면 주변 장소를 찾는 중이다.
type Picker = { address: PendingPlace; candidates: PlaceCandidate[] | null };

// 확인창 종류
// - place: 가게(장소)를 검색해서 고른 경우
// - saved: 주소를 골랐는데, 그 주소에 이미 기록한 장소가 하나 있는 경우
// - address: 주소를 골랐는데, 주변에서 장소를 찾지 못해 주소 그대로 기록하는 경우
type Confirm =
  | { kind: "place"; target: PendingPlace }
  | { kind: "saved"; target: PendingPlace; picker: Picker }
  | { kind: "address"; target: PendingPlace };

type MarkerRef = RefObject<google.maps.marker.AdvancedMarkerElement | null>;

// 맞는 장소인지 확인받는 동안 지도에 핀을 찍어 둔다. 이미 찍힌 핀은 지운다.
function showPreviewPin(
  map: google.maps.Map,
  markerRef: MarkerRef,
  position: google.maps.LatLngLiteral
) {
  if (markerRef.current) {
    markerRef.current.map = null;
  }

  const pinBox = document.createElement("div");
  pinBox.style.cssText = "width:40px;height:40px;";
  pinBox.innerHTML = `
    <svg width="40" height="40" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      <path fill="${MARK_COLOR}" d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>
    </svg>
  `;

  markerRef.current = new google.maps.marker.AdvancedMarkerElement({
    map,
    position,
    content: pinBox,
  });
  map.panTo(position);
}

export function SearchOverlay({
  map,
  places,
}: {
  map: google.maps.Map;
  places: Place[];
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [picker, setPicker] = useState<Picker | null>(null);
  const previewMarkerRef = useRef<google.maps.marker.AdvancedMarkerElement | null>(
    null
  );
  const autocompleteRef = useRef<google.maps.places.PlaceAutocompleteElement | null>(
    null
  );
  // 검색창 이벤트 안에서 최신 장소 목록을 읽으려고 ref에 담아 둔다.
  // (places를 아래 effect 의존성에 넣으면 기록이 바뀔 때마다 검색창이 새로 만들어진다.)
  const placesRef = useRef(places);
  // 주변 장소를 찾는 사이에 다른 장소를 고르거나 취소하면, 늦게 도착한 결과는 버린다.
  const requestIdRef = useRef(0);

  useEffect(() => {
    placesRef.current = places;
  }, [places]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const autocomplete = new google.maps.places.PlaceAutocompleteElement({
      // 지도가 막 생성된 시점엔 getBounds()가 아직 계산 전이라 undefined일 수 있어,
      // 항상 값이 있는 중심 좌표 기준으로 편향을 잡는다.
      locationBias: { center: map.getCenter()!, radius: 3000 },
    });
    // 포커스 시 WebKit이 커스텀 엘리먼트 자체에 기본으로 씌우는 테두리/그림자를 지운다.
    // (내부 input이 아니라 이 호스트 엘리먼트가 실제로 :focus를 받는 것으로 보인다.)
    autocomplete.style.cssText =
      "outline:none;box-shadow:none;border:none;-webkit-tap-highlight-color:transparent;";
    container.appendChild(autocomplete);
    autocompleteRef.current = autocomplete;

    // 내 실제 위치를 기준으로 가까운 순으로 검색 결과가 나오도록, 지도 화면 범위 대신
    // 현재 위치 반경으로 편향(bias)을 좁히고 거리 계산 기준점(origin)도 같이 지정한다.
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const here = {
            lat: position.coords.latitude,
            lng: position.coords.longitude,
          };
          autocomplete.origin = here;
          autocomplete.locationBias = { center: here, radius: 3000 };
        },
        (err) => {
          // http(비보안) 환경이나 권한 거부 시 여기로 오는데, 원인 확인용으로 남겨둔다.
          console.warn("위치 정보를 가져오지 못했습니다:", err.message);
        },
        { timeout: 20000 }
      );
    }

    // 선택 즉시 기록 화면으로 넘기지 않고, 지도에 핀부터 찍어서 맞는 장소인지
    // 한 번 확인받은 뒤에만 넘어가도록 한다. (동명 장소 오선택 방지)
    autocomplete.addEventListener("gmp-select", async (event) => {
      const requestId = ++requestIdRef.current;
      const { place } = await event.placePrediction.toPlace().fetchFields({
        fields: ["id", "displayName", "location", "types", "formattedAddress"],
      });

      if (requestId !== requestIdRef.current || !place.location) return;

      // 선택 즉시 포커스를 빼서 모바일 키보드가 확인창을 가리지 않게 한다.
      (document.activeElement as HTMLElement | null)?.blur();

      const location = {
        lat: place.location.lat(),
        lng: place.location.lng(),
      };
      showPreviewPin(map, previewMarkerRef, location);

      const selected: PendingPlace = {
        name: place.displayName ?? "",
        lat: location.lat,
        lng: location.lng,
        googlePlaceId: place.id,
      };

      if (!isAddressPlace(place.types)) {
        setPicker(null);
        setConfirm({ kind: "place", target: selected });
        return;
      }

      // 도로명 주소를 고른 경우. 구글은 주소와 그 건물의 가게에 서로 다른 place_id를 주기 때문에,
      // 주소를 그대로 저장하면 상호명으로 기록해 둔 가게와 다른 장소(다른 마커)가 된다.
      // 그래서 그 주소에 있는 장소를 다시 찾아, 가게의 place_id로 기록하게 한다.
      const buildingAddress = shortAddress(place.formattedAddress);
      const address: PendingPlace = {
        ...selected,
        name: buildingAddress || selected.name,
      };
      setConfirm(null);
      setPicker({ address, candidates: null });

      let nearby: NearbyPlace[] = [];
      try {
        nearby = await findPlacesNear(location);
      } catch (err) {
        console.warn("주변 장소를 찾지 못했습니다:", err);
      }
      if (requestId !== requestIdRef.current) return;

      // 같은 건물 주소인 장소만 남긴다. 주소 표기가 달라 하나도 안 맞으면 가까운 순 목록을 그대로 쓴다.
      const sameBuilding = nearby.filter((p) => isSameAddress(p.address, buildingAddress));
      const savedById = new Map(placesRef.current.map((p) => [p.googlePlaceId, p]));
      const candidates: PlaceCandidate[] = (sameBuilding.length > 0 ? sameBuilding : nearby)
        .map((p) => {
          const saved = savedById.get(p.googlePlaceId);
          // 이미 기록한 장소는 지도 마커와 같은 이름·좌표를 그대로 쓴다.
          return saved
            ? { ...p, name: saved.name, lat: saved.lat, lng: saved.lng, memoryCount: saved.memoryCount }
            : { ...p, memoryCount: null };
        })
        // 이미 기록한 장소를 위로 올린다. 나머지는 가까운 순서를 유지한다.
        .sort((a, b) => Number(b.memoryCount !== null) - Number(a.memoryCount !== null));

      if (candidates.length === 0) {
        setPicker(null);
        setConfirm({ kind: "address", target: address });
        return;
      }

      // 같은 건물에 이미 기록한 장소가 딱 하나면, 목록 대신 그 장소가 맞는지 바로 묻는다.
      const savedInBuilding =
        sameBuilding.length > 0 ? candidates.filter((p) => p.memoryCount !== null) : [];
      if (savedInBuilding.length === 1) {
        const target = savedInBuilding[0];
        showPreviewPin(map, previewMarkerRef, { lat: target.lat, lng: target.lng });
        setPicker(null);
        setConfirm({ kind: "saved", target, picker: { address, candidates } });
        return;
      }

      setPicker({ address, candidates });
    });

    return () => {
      autocomplete.remove();
      autocompleteRef.current = null;
    };
  }, [map]);

  const clearPreviewMarker = () => {
    if (previewMarkerRef.current) {
      previewMarkerRef.current.map = null;
      previewMarkerRef.current = null;
    }
  };

  const reset = () => {
    requestIdRef.current += 1; // 찾는 중인 주변 장소 결과를 버린다
    clearPreviewMarker();
    setConfirm(null);
    setPicker(null);
  };

  const goToNewMemory = (target: PendingPlace) => {
    const params = new URLSearchParams({
      name: target.name,
      lat: String(target.lat),
      lng: String(target.lng),
      googlePlaceId: target.googlePlaceId,
    });
    reset();
    router.push(`/places/new?${params.toString()}`);
  };

  const handleCancel = () => {
    reset();
    if (autocompleteRef.current) {
      autocompleteRef.current.value = "";
    }
  };

  // "다른 장소 고르기": 핀을 주소 위치로 되돌리고 목록을 연다.
  const openPicker = (next: Picker) => {
    showPreviewPin(map, previewMarkerRef, {
      lat: next.address.lat,
      lng: next.address.lng,
    });
    setConfirm(null);
    setPicker(next);
  };

  return (
    <>
      <div className="ml-4 min-w-0 max-w-xl flex-1 rounded-xl border border-gray-300 px-2 py-0.5">
        <div ref={containerRef} />
      </div>

      <ConfirmDialog
        open={confirm !== null}
        variant="sheet"
        title={
          confirm &&
          (confirm.kind === "address" ? (
            "이 주소로 기록할까요?"
          ) : (
            <>
              <span style={{ color: MARK_COLOR }}>{confirm.target.name}</span>
              {hasFinalConsonant(confirm.target.name) ? "이" : "가"} 맞나요?
            </>
          ))
        }
        description={
          confirm?.kind === "address" ? (
            <span style={{ color: MARK_COLOR }}>{confirm.target.name}</span>
          ) : confirm?.kind === "saved" ? (
            <>
              검색한 주소에 이미 기록한 장소예요.{" "}
              <button
                type="button"
                onClick={() => openPicker(confirm.picker)}
                className="underline"
              >
                다른 장소 고르기
              </button>
            </>
          ) : undefined
        }
        confirmText="확인"
        cancelText="취소"
        onConfirm={() => confirm && goToNewMemory(confirm.target)}
        onCancel={handleCancel}
      />

      {picker && (
        <PlacePickerSheet
          address={picker.address.name}
          candidates={picker.candidates}
          onPick={goToNewMemory}
          onUseAddress={() => goToNewMemory(picker.address)}
          onCancel={handleCancel}
        />
      )}
    </>
  );
}
