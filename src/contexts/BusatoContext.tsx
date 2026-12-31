import React, { useCallback, useEffect, useMemo, useState } from "react";
import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  apiCreateRegistro,
  apiDeleteRegistro,
  apiUpdateRegistro,
  fetchAnalytics,
  fetchCadastros,
  fetchCorretivasDia,
  fetchRegistroById,
  fetchRegistros,
  loadGestaoEquipamentos,
} from "@/lib/busato-service";
import type { RegistroOperacional } from "@/lib/busato-service";

// [Full file content needed]
