-- De Minas ERP - Migration 004: fornecedores iniciais informados no escopo.
-- Apenas os nomes são pré-cadastrados; contatos, endereço e demais dados devem ser preenchidos pelo proprietário.
INSERT INTO suppliers (name, notes)
SELECT 'Buba', 'Fornecedor inicial informado no planejamento do De Minas ERP.'
WHERE NOT EXISTS (SELECT 1 FROM suppliers WHERE name = 'Buba' COLLATE NOCASE);

INSERT INTO suppliers (name, notes)
SELECT 'Vila', 'Fornecedor inicial informado no planejamento do De Minas ERP.'
WHERE NOT EXISTS (SELECT 1 FROM suppliers WHERE name = 'Vila' COLLATE NOCASE);

INSERT INTO suppliers (name, notes)
SELECT 'Vereda da Serra', 'Fornecedor inicial informado no planejamento do De Minas ERP.'
WHERE NOT EXISTS (SELECT 1 FROM suppliers WHERE name = 'Vereda da Serra' COLLATE NOCASE);
