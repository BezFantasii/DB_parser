import assert from 'node:assert/strict';
import test from 'node:test';
import {marketplaceFor, productUrl, searchURL} from '../src/domain/marketplaces.ts';
import {searchContext} from '../src/domain/comparison.ts';
import {cleanProductName, combineProductName, parseRubles} from '../src/domain/product-text.ts';

test('Yandex search, product and card routes keep only the canonical product identity', () => {
  assert.equal(marketplaceFor('https://market.yandex.ru/search?text=Sony'),'yandex');
  assert.deepEqual(searchContext(searchURL('Sony & JBL','yandex')),{site:'yandex',query:'Sony & JBL'});
  for (const path of ['/product--sony-wh/12345','/card/sony-wh/12345','/product/12345']) {
    assert.equal(productUrl('https://market.yandex.ru'+path+'?sku=private#gallery','yandex').url,'https://market.yandex.ru'+path);
  }
  for (const address of ['http://market.yandex.ru/product/123','https://market.yandex.ru.evil.test/product/123','https://user:secret@market.yandex.ru/product/123','https://market.yandex.ru/cart']) {
    assert.throws(() => productUrl(address,'yandex'));
  }
});
test('product text is not an image caption, money string or repeated brand', () => {
  for (const text of ['Фото товара: худи на модели','Изображение товара Sony','На фото мужчина в худи','Image of headphones','1 299 ₽']) assert.equal(cleanProductName(text),null);
  assert.equal(cleanProductName('Фотоаппарат Sony Alpha'),'Фотоаппарат Sony Alpha');
  assert.equal(combineProductName('Sony','Sony WH-1000XM5'),'Sony WH-1000XM5');
  assert.equal(combineProductName('Sony','WH-1000XM5'),'Sony · WH-1000XM5');
  assert.equal(cleanProductName('  Наушники\u200b   Sony\n WH-1000XM5 '),'Наушники Sony WH-1000XM5');
  assert.equal(parseRubles('1\u2009234,50 ₽'),'1234.50');
  assert.equal(parseRubles('Sony 1000 1 234 ₽'),null);
});
