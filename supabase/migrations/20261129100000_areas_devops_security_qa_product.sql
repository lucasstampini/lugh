-- Áreas novas: 'devops', 'security', 'qa' e 'product', em interviewers.areas e em
-- profiles.areas (a lista é a mesma nas duas tabelas). Só amplia a lista aceita:
-- nenhum dado existente muda.

alter table public.interviewers drop constraint interviewers_areas_check;
alter table public.profiles drop constraint profiles_areas_check;

alter table public.interviewers
  add constraint interviewers_areas_check check (
    array_length(areas, 1) >= 1
    and areas <@ array[
      'software_engineer', 'ai_engineer', 'mobile', 'data',
      'devops', 'security', 'qa', 'product',
      'system_design', 'behavioral'
    ]
  );

alter table public.profiles
  add constraint profiles_areas_check check (
    areas is null
    or areas <@ array[
      'software_engineer', 'ai_engineer', 'mobile', 'data',
      'devops', 'security', 'qa', 'product',
      'system_design', 'behavioral'
    ]
  );
