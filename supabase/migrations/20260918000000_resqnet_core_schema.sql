CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "postgis";

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'citizen' CHECK (role IN ('authority', 'responder', 'citizen', 'admin')),
    agency_name TEXT,
    phone TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reports (
    id TEXT PRIMARY KEY,
    reporter_name TEXT DEFAULT 'Anonymous Citizen',
    phone TEXT,
    location_name TEXT NOT NULL,
    coordinates DOUBLE PRECISION[] NOT NULL,
    geom GEOMETRY(Point, 4326),
    hazard_type TEXT NOT NULL CHECK (hazard_type IN ('waterlogging', 'road_submerged', 'trapped_citizens', 'medical_emergency', 'power_outage', 'other')),
    severity TEXT NOT NULL CHECK (severity IN ('critical', 'high', 'medium', 'low')),
    description TEXT NOT NULL,
    image_url TEXT,
    ai_validation_score INT DEFAULT 90,
    ai_validated_category TEXT,
    ai_summary TEXT,
    status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'in_progress', 'resolved')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS weather_cache (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    location TEXT NOT NULL DEFAULT 'Chennai Velachery-Adyar Corridor',
    rainfall_mm_hr DOUBLE PRECISION NOT NULL,
    description TEXT NOT NULL,
    temperature_c DOUBLE PRECISION,
    humidity_pct INT,
    wind_speed_kmh DOUBLE PRECISION,
    high_tide_status TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS risk_zones (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    risk_score DOUBLE PRECISION NOT NULL CHECK (risk_score BETWEEN 0 AND 100),
    priority_level TEXT NOT NULL CHECK (priority_level IN ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW')),
    population_at_risk INT NOT NULL DEFAULT 0,
    predicted_water_level_30m DOUBLE PRECISION DEFAULT 0.0,
    predicted_water_level_1h DOUBLE PRECISION DEFAULT 0.0,
    status TEXT NOT NULL DEFAULT 'monitoring' CHECK (status IN ('safe', 'monitoring', 'warning', 'evacuating', 'submerged')),
    center_coordinates DOUBLE PRECISION[] NOT NULL,
    boundary_geom GEOMETRY(Polygon, 4326),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS simulations (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    rainfall_mm_hr DOUBLE PRECISION NOT NULL,
    dam_discharge_m3s DOUBLE PRECISION NOT NULL,
    canal_blockage_pct INT DEFAULT 50,
    affected_zones_count INT DEFAULT 0,
    predicted_submerged_area_km2 DOUBLE PRECISION DEFAULT 0.0,
    estimated_affected_people INT DEFAULT 0,
    effectiveness_score INT DEFAULT 85,
    outcome TEXT,
    lessons_learned TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS decision_knowledge (
    id TEXT PRIMARY KEY,
    historical_event TEXT NOT NULL,
    similarity_pct INT NOT NULL,
    key_matches TEXT[] NOT NULL,
    retrieved_strategy TEXT NOT NULL,
    historical_outcome TEXT NOT NULL,
    ai_refinement TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS resources (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('boat', 'pump', 'ambulance', 'ndrf', 'bus', 'fire_truck')),
    status TEXT NOT NULL CHECK (status IN ('available', 'en_route', 'deployed', 'maintenance')),
    assigned_zone_id TEXT,
    coordinates DOUBLE PRECISION[] NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS shelters (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    address TEXT NOT NULL,
    capacity INT NOT NULL,
    current_occupancy INT DEFAULT 0,
    status TEXT NOT NULL CHECK (status IN ('open', 'filling_fast', 'full', 'closed')),
    contact_phone TEXT,
    has_medical_unit BOOLEAN DEFAULT TRUE,
    has_food_supply BOOLEAN DEFAULT TRUE,
    coordinates DOUBLE PRECISION[] NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hospitals (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    total_beds INT NOT NULL,
    available_icu_beds INT DEFAULT 0,
    trauma_center_active BOOLEAN DEFAULT TRUE,
    status TEXT NOT NULL CHECK (status IN ('operational', 'strained', 'diverting', 'flooded')),
    coordinates DOUBLE PRECISION[] NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS evacuation_routes (
    id TEXT PRIMARY KEY,
    origin_name TEXT NOT NULL,
    destination_shelter_name TEXT NOT NULL,
    destination_shelter_id TEXT REFERENCES shelters(id),
    safety_score_pct INT NOT NULL DEFAULT 95,
    hazards_avoided TEXT[] NOT NULL,
    waypoints DOUBLE PRECISION[][] NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

DO $$
DECLARE
    table_name TEXT;
BEGIN
    FOREACH table_name IN ARRAY ARRAY['reports', 'risk_zones', 'shelters', 'resources', 'decision_knowledge', 'simulations', 'hospitals'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
        IF NOT EXISTS (
            SELECT 1 FROM pg_policies
            WHERE schemaname = 'public' AND tablename = table_name AND policyname = 'Allow public all'
        ) THEN
            EXECUTE format('CREATE POLICY "Allow public all" ON %I FOR ALL USING (true) WITH CHECK (true)', table_name);
        END IF;
    END LOOP;
END $$;
