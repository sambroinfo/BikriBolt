/// <reference types="google.maps" />
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APILoadingStatus,
  APIProvider,
  ColorScheme,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';

interface StudioLocatorMapProps {
  theme: 'dark' | 'light';
}

interface HubPreset {
  id: string;
  label: string;
  center: google.maps.LatLngLiteral;
  regionCode: string;
}

interface CategoryFilter {
  id: string;
  label: string;
  queryPrefix: string;
}

interface PlaceResultItem {
  id: string;
  displayName: string;
  formattedAddress: string;
  location: google.maps.LatLngLiteral;
  rating?: number | null;
  businessStatus?: string | null;
}

const HUB_PRESETS: HubPreset[] = [
  {
    id: 'sf',
    label: 'San Francisco',
    center: { lat: 37.7749, lng: -122.4194 },
    regionCode: 'US',
  },
  {
    id: 'nyc',
    label: 'New York',
    center: { lat: 40.7128, lng: -74.006 },
    regionCode: 'US',
  },
  {
    id: 'london',
    label: 'London',
    center: { lat: 51.5074, lng: -0.1278 },
    regionCode: 'GB',
  },
  {
    id: 'tokyo',
    label: 'Tokyo',
    center: { lat: 35.6762, lng: 139.6503 },
    regionCode: 'JP',
  },
];

const CATEGORY_FILTERS: CategoryFilter[] = [
  {
    id: 'flagship',
    label: 'Flagship Electronics',
    queryPrefix: 'computer hardware flagship store',
  },
  {
    id: 'service',
    label: 'Authorized Service',
    queryPrefix: 'computer repair electronics service',
  },
  {
    id: 'studio',
    label: 'Creator Studios',
    queryPrefix: 'creative technology coworking design studio',
  },
];

const ATTRIBUTION_ID = 'gmp_mcp_codeassist_v1_aistudio';

function isQuotaError(err: unknown): boolean {
  const raw =
    err instanceof Error
      ? `${err.name} ${err.message}`
      : typeof err === 'object' && err !== null
        ? JSON.stringify(err)
        : String(err);
  const lower = raw.toLowerCase();
  return (
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('over_query_limit') ||
    lower.includes('quotaexceedederror') ||
    lower.includes('overquotamaperror') ||
    lower.includes('quota')
  );
}

function dispatchQuotaExceeded(): void {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
}

function serializeLatLngVal(
  pt: google.maps.LatLng | google.maps.LatLngLiteral | null | undefined
): string {
  if (!pt) return '';
  const lat = typeof pt.lat === 'function' ? pt.lat() : pt.lat;
  const lng = typeof pt.lng === 'function' ? pt.lng() : pt.lng;
  return `${lat},${lng}`;
}

function serializeAutocompleteOptions(
  opts: Partial<google.maps.places.AutocompleteRequest>
): string {
  return [
    opts.language ?? '',
    opts.region ?? '',
    serializeLatLngVal(opts.origin),
  ].join('|');
}

function useAutocompleteSuggestions(
  inputString: string,
  requestOptions: Partial<google.maps.places.AutocompleteRequest> = {}
) {
  const placesLib = useMapsLibrary('places');

  const sessionTokenRef =
    useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const requestOptionsRef = useRef(requestOptions);

  useEffect(() => {
    requestOptionsRef.current = requestOptions;
  });

  const [suggestions, setSuggestions] = useState<
    google.maps.places.AutocompleteSuggestion[]
  >([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const trimmed = inputString.trim();
  const optionsKey = serializeAutocompleteOptions(requestOptions);

  useEffect(() => {
    if (!placesLib) return;

    if (trimmed.length < 2) {
      lastFetchedKeyRef.current = null;
      setSuggestions((prev) => (prev.length > 0 ? [] : prev));
      setError(null);
      setIsLoading(false);
      return;
    }

    const requestKey = `${trimmed}::${optionsKey}::${retryCount}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    let completed = false;

    const timerId = window.setTimeout(() => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;

      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      const request: google.maps.places.AutocompleteRequest = {
        ...requestOptionsRef.current,
        input: trimmed,
        sessionToken: sessionTokenRef.current,
      };

      setIsLoading(true);
      setError(null);

      AutocompleteSuggestion.fetchAutocompleteSuggestions(request)
        .then((res) => {
          if (cancelled) return;
          completed = true;
          setSuggestions(res.suggestions ?? []);
          setIsLoading(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          completed = true;
          setSuggestions([]);
          setIsLoading(false);
          if (isQuotaError(err)) {
            dispatchQuotaExceeded();
          }
          setError(err instanceof Error ? err : new Error(String(err)));
        });
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      if (!completed) {
        if (lastFetchedKeyRef.current === requestKey) {
          lastFetchedKeyRef.current = null;
        }
        setIsLoading(false);
      }
    };
  }, [placesLib, trimmed, optionsKey, retryCount]);

  const retry = useCallback(() => {
    lastFetchedKeyRef.current = null;
    setError(null);
    setRetryCount((c) => c + 1);
  }, []);

  const resetSession = useCallback(() => {
    sessionTokenRef.current = null;
    lastFetchedKeyRef.current = null;
    setError(null);
    setSuggestions([]);
    setIsLoading(false);
  }, []);

  return {
    suggestions,
    isLoading,
    error,
    retry,
    resetSession,
  };
}

interface StudioMarkerProps {
  place: PlaceResultItem;
  isSelected: boolean;
  onSelect: (place: PlaceResultItem) => void;
  onClose: () => void;
}

function StudioMarker({
  place,
  isSelected,
  onSelect,
  onClose,
}: StudioMarkerProps) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const directionsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    place.displayName
  )}&query_place_id=${encodeURIComponent(place.id)}`;

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={place.location}
        title={place.displayName}
        clickable
        onClick={() => onSelect(place)}
      >
        <Pin
          background={isSelected ? '#2563eb' : '#11141b'}
          borderColor={isSelected ? '#93c5fd' : '#d4dce8'}
          glyphColor={isSelected ? '#f8fafc' : '#3b82f6'}
          scale={isSelected ? 1.2 : 1.0}
        />
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow anchor={marker} maxWidth={260} onCloseClick={onClose}>
          <div className="map-infowindow">
            <div className="map-infowindow-title">{place.displayName}</div>
            {place.formattedAddress && (
              <div className="map-infowindow-addr">{place.formattedAddress}</div>
            )}
            {(place.rating != null || place.businessStatus) && (
              <div className="map-infowindow-meta">
                {place.rating != null ? `Rating ${place.rating.toFixed(1)}` : ''}
                {place.rating != null && place.businessStatus ? ' · ' : ''}
                {place.businessStatus
                  ? place.businessStatus.replace(/_/g, ' ').toLowerCase()
                  : ''}
              </div>
            )}
            <a
              href={directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="map-infowindow-link"
            >
              View on Google Maps
            </a>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function StudioLocatorInner({ theme }: StudioLocatorMapProps) {
  const map = useMap();
  const placesLib = useMapsLibrary('places');
  const apiStatus = useApiLoadingStatus();

  const [selectedHub, setSelectedHub] = useState<HubPreset>(HUB_PRESETS[0]);
  const [selectedCategory, setSelectedCategory] = useState<CategoryFilter>(
    CATEGORY_FILTERS[0]
  );
  const [searchInput, setSearchInput] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const [places, setPlaces] = useState<PlaceResultItem[]>([]);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const lastSearchKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<boolean>(false);

  useEffect(() => {
    if (apiStatus === APILoadingStatus.AUTH_FAILURE) {
      dispatchQuotaExceeded();
    }
  }, [apiStatus]);

  const {
    suggestions,
    error: autocompleteError,
    retry: retryAutocomplete,
    resetSession,
  } = useAutocompleteSuggestions(searchInput, {
    language: 'en',
  });

  const runPlaceSearch = useCallback(
    async (
      textQuery: string,
      center: google.maps.LatLngLiteral,
      searchKey: string,
      force = false
    ) => {
      if (!placesLib || inFlightRef.current) return;
      if (!force && lastSearchKeyRef.current === searchKey) return;

      lastSearchKeyRef.current = searchKey;
      inFlightRef.current = true;
      setSearchLoading(true);
      setSearchError(null);

      try {
        const { Place } = placesLib;
        const request = {
          textQuery,
          fields: [
            'displayName',
            'formattedAddress',
            'location',
            'rating',
            'businessStatus',
          ],
          locationBias: center,
          maxResultCount: 6,
          language: 'en',
          internalUsageAttributionIds: [ATTRIBUTION_ID],
        } as google.maps.places.SearchByTextRequest;

        const { places: rawPlaces } = await Place.searchByText(request);
        const normalized: PlaceResultItem[] = [];

        for (const p of rawPlaces ?? []) {
          if (!p.location) continue;
          const loc = p.location;
          const lat = typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat);
          const lng = typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng);
          normalized.push({
            id: p.id || `${lat}-${lng}`,
            displayName: p.displayName || 'Authorized Partner',
            formattedAddress: p.formattedAddress || '',
            location: { lat, lng },
            rating: p.rating ?? null,
            businessStatus: p.businessStatus ? String(p.businessStatus) : null,
          });
        }

        setPlaces(normalized);
        if (normalized.length > 0) {
          setSelectedPlaceId(normalized[0].id);
          if (map) {
            map.panTo(normalized[0].location);
            map.setZoom(12);
          }
        } else {
          setSelectedPlaceId(null);
          if (map) {
            map.panTo(center);
            map.setZoom(12);
          }
        }
      } catch (err: unknown) {
        if (isQuotaError(err)) {
          dispatchQuotaExceeded();
          setSearchError(
            'Location search is temporarily unavailable due to API quota limits.'
          );
        } else {
          setSearchError('Unable to load nearby partner locations right now.');
        }
      } finally {
        inFlightRef.current = false;
        setSearchLoading(false);
      }
    },
    [placesLib, map]
  );

  // Initial and preset/category search
  useEffect(() => {
    if (!placesLib) return;
    const queryText = `${selectedCategory.queryPrefix} in ${selectedHub.label}`;
    const key = `${selectedHub.id}::${selectedCategory.id}`;
    void runPlaceSearch(queryText, selectedHub.center, key);
  }, [placesLib, selectedHub, selectedCategory, runPlaceSearch]);

  const handleHubSelect = (hub: HubPreset) => {
    setSelectedHub(hub);
    setDropdownOpen(false);
    if (map) {
      map.panTo(hub.center);
      map.setZoom(12);
    }
  };

  const handleCategorySelect = (category: CategoryFilter) => {
    setSelectedCategory(category);
  };

  const handleSuggestionClick = async (
    suggestion: google.maps.places.AutocompleteSuggestion
  ) => {
    if (!placesLib || !suggestion.placePrediction) return;

    const place = suggestion.placePrediction.toPlace();
    try {
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location', 'viewport'],
      });
      resetSession();
      setDropdownOpen(false);
      const label = place.displayName || suggestion.placePrediction.text.text;
      setSearchInput(label);

      if (place.location) {
        const lat =
          typeof place.location.lat === 'function'
            ? place.location.lat()
            : Number(place.location.lat);
        const lng =
          typeof place.location.lng === 'function'
            ? place.location.lng()
            : Number(place.location.lng);
        const targetCenter = { lat, lng };

        if (map) {
          if (place.viewport) {
            map.fitBounds(place.viewport);
          } else {
            map.panTo(targetCenter);
            map.setZoom(13);
          }
        }

        const queryText = `${selectedCategory.queryPrefix} near ${label}`;
        void runPlaceSearch(
          queryText,
          targetCenter,
          `custom::${label}::${selectedCategory.id}`,
          true
        );
      }
    } catch (err: unknown) {
      if (isQuotaError(err)) {
        dispatchQuotaExceeded();
      }
      setSearchError('Unable to retrieve details for the selected location.');
    }
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = searchInput.trim();
    if (!clean) return;
    setDropdownOpen(false);
    const queryText = `${selectedCategory.queryPrefix} ${clean}`;
    void runPlaceSearch(
      queryText,
      selectedHub.center,
      `manual::${clean}::${selectedCategory.id}`,
      true
    );
  };

  const handleCardSelect = (place: PlaceResultItem) => {
    setSelectedPlaceId(place.id);
    if (map) {
      map.panTo(place.location);
      map.setZoom(14);
    }
  };

  const mapFailed =
    apiStatus === APILoadingStatus.FAILED ||
    apiStatus === APILoadingStatus.AUTH_FAILURE;

  return (
    <div className="studios-layout">
      <div className="studios-sidebar">
        <form className="studios-search-wrap" onSubmit={handleSearchSubmit}>
          <div className="studios-search-row">
            <input
              type="text"
              className="workspace-input"
              placeholder="Search city or neighborhood..."
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setDropdownOpen(true);
              }}
              onFocus={() => setDropdownOpen(true)}
              aria-label="Search city or neighborhood for SAMGROVE studios"
            />
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={searchLoading || !placesLib}
            >
              {searchLoading ? 'Searching...' : 'Search'}
            </button>
          </div>

          {autocompleteError && (
            <div className="studios-inline-note">
              <span>Suggestions paused.</span>
              <button
                type="button"
                className="workspace-link"
                onClick={retryAutocomplete}
              >
                Retry
              </button>
            </div>
          )}

          {dropdownOpen && suggestions.length > 0 && (
            <ul className="studios-autocomplete-list" role="listbox">
              {suggestions.map((suggestion) => {
                const pred = suggestion.placePrediction;
                if (!pred) return null;
                return (
                  <li key={pred.placeId || pred.text.text}>
                    <button
                      type="button"
                      className="studios-autocomplete-item"
                      onClick={() => void handleSuggestionClick(suggestion)}
                    >
                      {pred.text.text}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </form>

        <div className="studios-control-group">
          <span className="studios-control-label">Global Hubs</span>
          <div className="studios-pill-row">
            {HUB_PRESETS.map((hub) => (
              <button
                key={hub.id}
                type="button"
                className={`pill-option studios-pill${
                  selectedHub.id === hub.id ? ' is-active' : ''
                }`}
                onClick={() => handleHubSelect(hub)}
              >
                {hub.label}
              </button>
            ))}
          </div>
        </div>

        <div className="studios-control-group">
          <span className="studios-control-label">Experience Type</span>
          <div className="studios-pill-row">
            {CATEGORY_FILTERS.map((cat) => (
              <button
                key={cat.id}
                type="button"
                className={`seg-btn${
                  selectedCategory.id === cat.id ? ' is-active' : ''
                }`}
                onClick={() => handleCategorySelect(cat)}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {searchError && (
          <div className="workspace-alert workspace-alert-error">
            {searchError}
          </div>
        )}

        <div className="studios-results-list">
          {searchLoading ? (
            <p className="workspace-muted">
              Locating {selectedCategory.label.toLowerCase()} near{' '}
              {selectedHub.label}...
            </p>
          ) : places.length === 0 ? (
            <p className="workspace-muted">
              No matching locations found for this area. Try another hub or
              search query.
            </p>
          ) : (
            places.map((place) => {
              const active = place.id === selectedPlaceId;
              return (
                <button
                  key={place.id}
                  type="button"
                  className={`studio-result-card${active ? ' is-active' : ''}`}
                  onClick={() => handleCardSelect(place)}
                >
                  <div className="studio-result-head">
                    <span className="studio-result-name">
                      {place.displayName}
                    </span>
                    {place.rating != null && (
                      <span className="studio-result-rating">
                        {place.rating.toFixed(1)}
                      </span>
                    )}
                  </div>
                  {place.formattedAddress && (
                    <span className="studio-result-addr">
                      {place.formattedAddress}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>

      <div className="studios-map-frame">
        {mapFailed ? (
          <div className="studios-map-fallback">
            <p className="workspace-muted">
              Interactive map could not be loaded right now. Check your Maps API
              configuration or network connection.
            </p>
          </div>
        ) : (
          <GoogleMap
            mapId="DEMO_MAP_ID"
            defaultCenter={HUB_PRESETS[0].center}
            defaultZoom={12}
            colorScheme={
              theme === 'dark' ? ColorScheme.DARK : ColorScheme.LIGHT
            }
            gestureHandling="greedy"
            disableDefaultUI={false}
            mapTypeControl={false}
            streetViewControl={false}
            internalUsageAttributionIds={[ATTRIBUTION_ID]}
            style={{ width: '100%', height: '100%' }}
            onClick={() => setSelectedPlaceId(null)}
          >
            {places.map((place) => (
              <StudioMarker
                key={place.id}
                place={place}
                isSelected={place.id === selectedPlaceId}
                onSelect={handleCardSelect}
                onClose={() => setSelectedPlaceId(null)}
              />
            ))}
          </GoogleMap>
        )}
      </div>
    </div>
  );
}

export function StudioLocatorMap({ theme }: StudioLocatorMapProps) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

  return (
    <section id="studios" className="studios-section">
      <div className="container">
        <div className="section-header-stack">
          <span className="section-kicker">Experience &amp; Service Locator</span>
          <h2 className="section-title">Find a SAMGROVE Studio.</h2>
          <p className="section-sub">
            Explore flagship retail partners, authorized hardware service hubs,
            and creative technology studios powered by live Google Maps Place
            Search.
          </p>
        </div>

        {!apiKey ? (
          <div className="workspace-card">
            <p className="workspace-muted">
              Google Maps API key is not configured for this preview environment.
            </p>
          </div>
        ) : (
          <APIProvider
            apiKey={apiKey}
            libraries={['places', 'marker']}
            language="en"
            region="US"
          >
            <StudioLocatorInner theme={theme} />
          </APIProvider>
        )}
      </div>
    </section>
  );
}
