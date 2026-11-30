-- =====================================================================
-- Начальные справочники
-- =====================================================================
insert into roles (code, name) values
  ('admin', 'Администратор'),
  ('manager', 'Руководитель'),
  ('storekeeper', 'Складчик')
on conflict do nothing;

insert into warehouses (code, name, address, is_default)
values ('UKG-1', 'Основной склад', 'г. Усть-Каменогорск', true)
on conflict do nothing;

insert into storage_locations (warehouse_id, name)
select w.id, x.name from warehouses w
cross join (values ('Склад Канат'), ('Ремдор контейнер')) as x(name)
where w.code = 'UKG-1'
on conflict do nothing;

insert into equipment_types (code, name, sort_order) values
  ('abz', 'АБЗ', 10),
  ('kdu', 'КДУ', 20),
  ('conveyor', 'Конвейерное оборудование', 30),
  ('burner', 'Горелки', 40),
  ('production', 'Производственное оборудование', 50),
  ('other', 'Другое', 90)
on conflict do nothing;

insert into units (code, name) values
  ('шт', 'штука'), ('комп', 'комплект'), ('м', 'метр'), ('рулон', 'рулон'),
  ('ящик', 'ящик'), ('коробка', 'коробка'), ('кг', 'килограмм'), ('л', 'литр'),
  ('пара', 'пара'), ('мешок', 'мешок'), ('упак', 'упаковка')
on conflict do nothing;

insert into categories (name) values
  ('Конвейерные ленты и ролики'), ('Дробильное оборудование'), ('Подшипники'),
  ('Горелки и топливная система'), ('Электрооборудование'), ('Гидравлика и пневматика'),
  ('Битумная система'), ('Цепи, звёздочки, приводы'), ('Крепёж'), ('Прочее')
on conflict do nothing;

insert into settings (key, value) values
  ('company', '{"name": "ТОО «Erma»", "city": "Усть-Каменогорск", "timezone": "Asia/Almaty"}'),
  ('notifications', '{"low_stock": true, "telegram_enabled": false}')
on conflict do nothing;
