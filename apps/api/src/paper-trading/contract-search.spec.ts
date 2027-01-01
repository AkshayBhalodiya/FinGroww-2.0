import { contractIndices, ContractSet, searchContracts } from '@atp/types';

const set = (underlying: string, atmStrike: number, strikeStep: number, lotSize: number): ContractSet => ({
  underlying,
  atmStrike,
  strikeStep,
  lotSize,
  optionExpiries: ['2027-01-05', '2027-01-12'],
  futureExpiries: ['2027-01-25', '2027-02-23'],
});
const SETS = [set('NIFTY', 25300, 50, 65), set('BANKNIFTY', 62900, 100, 30)];
const symbols = (query: string) => searchContracts(query, SETS).map((r) => r.symbol);

describe('contractIndices', () => {
  it.each([
    ['NIFTY 25300 CE', ['NIFTY']],
    ['bank nifty fut', ['BANKNIFTY']],
    ['banknif 63000', ['BANKNIFTY']],
    ['nifty', ['NIFTY']],
  ])('reads %s as a contract search', (query, indices) => {
    expect(contractIndices(query)).toEqual(indices);
  });

  it.each(['RELIANCE', 'bank', 'NIFTYBEES', 'HDFC BANK', ''])('leaves %s to the share search', (query) => {
    expect(contractIndices(query)).toEqual([]);
  });
});

describe('searchContracts', () => {
  it('lists one strike and side for every option expiry', () => {
    expect(symbols('NIFTY 25300 CE')).toEqual(['NIFTY-20270105-25300-CE', 'NIFTY-20270112-25300-CE']);
  });

  it('lists the futures', () => {
    expect(symbols('nifty fut')).toEqual(['NIFTY-20270125-FUT', 'NIFTY-20270223-FUT']);
  });

  it('gives calls and puts for a strike without a side', () => {
    expect(symbols('NIFTY 25350').slice(0, 2)).toEqual(['NIFTY-20270105-25350-CE', 'NIFTY-20270105-25350-PE']);
  });

  it('uses the at-the-money strike for a side without a strike', () => {
    expect(symbols('banknifty pe')).toEqual(['BANKNIFTY-20270105-62900-PE', 'BANKNIFTY-20270112-62900-PE']);
  });

  it('shows futures and the nearest at-the-money options for an index alone', () => {
    expect(symbols('NIFTY')).toEqual([
      'NIFTY-20270125-FUT',
      'NIFTY-20270223-FUT',
      'NIFTY-20270105-25300-CE',
      'NIFTY-20270105-25300-PE',
    ]);
  });

  it('finds nothing for a strike the index does not have', () => {
    expect(symbols('NIFTY 25333 CE')).toEqual([]);
  });

  it('carries the lot size and expiry of each row', () => {
    expect(searchContracts('banknifty fut', SETS)[0]).toMatchObject({ lotSize: 30, expiry: '2027-01-25', type: 'FUT' });
  });
});
