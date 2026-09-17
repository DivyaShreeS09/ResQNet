import dotenv from 'dotenv';
dotenv.config();

import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.SUPABASE_URL || '';
const supabaseKey = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_KEY || '';

if (!supabaseUrl || !supabaseKey) {
  console.error('Supabase URL or key is missing; set SUPABASE_URL and SUPABASE_ANON_KEY (or SUPABASE_KEY) before checking the remote schema.');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey);

async function checkSupabase() {
  console.log('🔍 Inspecting Supabase Tables via REST API...');

  const tables = ['reports', 'risk_zones', 'shelters', 'resources', 'decision_knowledge', 'simulations', 'hospitals'];

  for (const table of tables) {
    try {
      const { data, error } = await supabase.from(table).select('*').limit(5);
      if (error) {
        console.log(`❌ Table "${table}": Error -> ${error.message} (Code: ${error.code})`);
      } else {
        console.log(`✅ Table "${table}": Found ${data?.length || 0} rows.`);
        if (data && data.length > 0) {
          console.log(`   Sample item:`, JSON.stringify(data[0]).substring(0, 100));
        }
      }
    } catch (e: any) {
      console.log(`❌ Table "${table}": Exception -> ${e.message}`);
    }
  }
}

checkSupabase();
