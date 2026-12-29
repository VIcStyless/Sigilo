import { expect, test } from 'vitest';
import { okMail, suggest } from '../src/lib/mail.ts';

test('slips in the address', () => {
  for (const [x, y] of [['vega@gmial.com', 'vega@gmail.com'], ['vega@gamil.com', 'vega@gmail.com'], ['vega@gmai.com', 'vega@gmail.com'], ['vega@gmail.con', 'vega@gmail.com'], ['vega@gmail.es', 'vega@gmail.com'], ['Vega@Hotmial.com', 'vega@hotmail.com'], ['vega@hotmail.con', 'vega@hotmail.com'], ['vega@outlok.com', 'vega@outlook.com'], ['vega@yaho.es', 'vega@yahoo.es'], ['vega@iclod.com', 'vega@icloud.com'], ['vega@protonmial.com', 'vega@protonmail.com']] as const) expect(suggest(x), x).toBe(y);
});
test('addresses that are fine are left alone', () => {
  for (const x of ['vega@gmail.com', 'vega@hotmail.es', 'vega@live.com', 'vega@email.com', 'vega@mail.com', 'vega@ymail.com', 'vega@me.com', 'vega@gmx.es', 'vega@uam.es', 'vega@educa.madrid.org', 'vega@empresa.com', 'vega@proton.me', 'vega@hey.com', 'vega@aol.com', 'vega@live.es', 'vega@msn.com', 'vega@mail.ru', 'vega@orange.es', 'vega@example.com', 'vega@', 'vega', '', 'vega@gmail']) expect(suggest(x), x).toBeNull();
});
test('what counts as an address', () => {
  for (const x of ['a@b.es', ' vega.lopez+sigilo@mail.uam.es ', 'ñu@correo.es']) expect(okMail(x), x).toBe(true);
  for (const x of ['vega', 'vega@', '@gmail.com', 'vega@gmail', 'vega@gmail.', 'vega@gmail.c', 'dos correos@gmail.com', 'a@b@c.es']) expect(okMail(x), x).toBe(false);
});
