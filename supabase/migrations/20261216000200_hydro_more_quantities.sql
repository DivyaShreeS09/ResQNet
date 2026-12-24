-- Phase 2D: further published National Water Data Portal series that share the same file layout.
-- Cadence and meaning are per quantity; nothing is converted between them (a daily total is not an hourly reading).
ALTER TYPE hydro_quantity ADD VALUE IF NOT EXISTS 'rainfall_daily_mm';     -- manual daily rainfall, mm
ALTER TYPE hydro_quantity ADD VALUE IF NOT EXISTS 'air_temperature_c';     -- telemetry air temperature, degrees Celsius
ALTER TYPE hydro_quantity ADD VALUE IF NOT EXISTS 'river_discharge_m3s';   -- manual daily river discharge, m3/s
