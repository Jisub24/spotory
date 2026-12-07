// 검색에서 도로명 주소를 고른 경우를 다루는 함수들.
// 구글은 가게와 그 가게가 있는 건물 주소를 서로 다른 장소로 보고 place_id도 따로 준다.
// 그래서 주소를 그대로 저장하면, 상호명으로 이미 기록한 가게와 다른 장소(다른 마커)가 된다.

// 가게가 아니라 주소 자체를 뜻하는 구글 장소 종류
const ADDRESS_TYPES = ["street_address", "premise", "subpremise", "street_number"];

// 주소 위치에서 이 거리 안의 장소를 같은 건물 후보로 찾는다
export const NEARBY_RADIUS_M = 50;

export type NearbyPlace = {
  name: string;
  lat: number;
  lng: number;
  googlePlaceId: string;
  address: string;
};

export function isAddressPlace(types: string[] | null | undefined): boolean {
  if (!types || types.includes("establishment")) return false;
  return types.some((type) => ADDRESS_TYPES.includes(type));
}

// "대한민국 서울특별시 마포구 동교로 200" → "서울특별시 마포구 동교로 200"
export function shortAddress(formattedAddress: string | null | undefined): string {
  return (formattedAddress ?? "").replace(/^대한민국\s*/, "").replace(/\s+/g, " ").trim();
}

// 가게 주소가 검색한 건물 주소로 시작하면 같은 건물로 본다.
// "동교로 200 1층"은 같은 건물이고, "동교로 200-1"·"동교로 2001"은 다른 건물이다.
export function isSameAddress(placeAddress: string, buildingAddress: string): boolean {
  const place = shortAddress(placeAddress);
  const building = shortAddress(buildingAddress);
  if (!place || !building || !place.startsWith(building)) return false;
  const rest = place.slice(building.length);
  return rest === "" || /^[\s,(]/.test(rest);
}

// 주소 위치 근처의 가게를 가까운 순으로 찾는다. 주소 자체인 결과는 뺀다.
export async function findPlacesNear(location: google.maps.LatLngLiteral): Promise<NearbyPlace[]> {
  const { places } = await google.maps.places.Place.searchNearby({
    fields: ["id", "displayName", "location", "formattedAddress", "types"],
    locationRestriction: { center: location, radius: NEARBY_RADIUS_M },
    maxResultCount: 20,
    rankPreference: google.maps.places.SearchNearbyRankPreference.DISTANCE,
  });

  return places.flatMap((place) =>
    place.location && place.displayName && !isAddressPlace(place.types)
      ? [
          {
            name: place.displayName,
            lat: place.location.lat(),
            lng: place.location.lng(),
            googlePlaceId: place.id,
            address: shortAddress(place.formattedAddress),
          },
        ]
      : []
  );
}
