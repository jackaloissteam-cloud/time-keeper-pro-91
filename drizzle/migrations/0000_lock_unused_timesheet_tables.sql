DROP POLICY IF EXISTS "Jeder kann Monatszettel anlegen" ON public.timesheet_months;
DROP POLICY IF EXISTS "Jeder kann Monatszettel bearbeiten" ON public.timesheet_months;
DROP POLICY IF EXISTS "Jeder kann Monatszettel lesen" ON public.timesheet_months;
DROP POLICY IF EXISTS "Jeder kann Einstellungen bearbeiten" ON public.timesheet_settings;
DROP POLICY IF EXISTS "Jeder kann Einstellungen lesen" ON public.timesheet_settings;
REVOKE ALL ON public.timesheet_months FROM anon, authenticated;
REVOKE ALL ON public.timesheet_settings FROM anon, authenticated;
COMMENT ON TABLE public.timesheet_months IS 'DEPRECATED: app stores timesheets only in the browser';
COMMENT ON TABLE public.timesheet_settings IS 'DEPRECATED: app stores settings only in the browser';