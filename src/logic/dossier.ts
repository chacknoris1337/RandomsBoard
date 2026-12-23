import { pick, rand, shuffle } from './random';

export interface Dossier { name: string; job: string; health: string; bag: string; score: number }
type Trait = [string, number];
const NAMES = ['Аня', 'Борис', 'Вера', 'Глеб', 'Даша', 'Егор', 'Жанна', 'Захар', 'Инга', 'Клим', 'Лада', 'Марк', 'Нина', 'Олег', 'Поля', 'Рома', 'Соня', 'Тимур', 'Ульяна', 'Фёдор'];
const JOBS: Trait[] = [['Врач', 5], ['Инженер', 5], ['Фермер', 4], ['Электрик', 4], ['Повар', 3], ['Учитель', 3], ['Пожарный', 4], ['Программист', 2], ['Юрист', 1], ['Блогер', 0], ['Астролог', 0]];
const HEALTH: Trait[] = [['Здоров как бык', 4], ['Марафонец', 3], ['Близорукость', 2], ['Аллергия на пыль', 1], ['Храпит', 1], ['Боязнь темноты', 0]];
const BAGS: Trait[] = [['Аптечка', 3], ['Мешок семян', 3], ['Набор инструментов', 3], ['Рация', 2], ['Гитара', 1], ['Коллекция марок', 0], ['Надувной фламинго', 0]];

// имена раздаются по кругу, чтобы в одной партии не было тёзок
let queue: string[] = [];
const nextName = () => (queue.length ? queue : (queue = shuffle([...NAMES]))).pop()!;

export function makeDossier(): Dossier {
  const j = pick(JOBS), h = pick(HEALTH), b = pick(BAGS);
  return { name: nextName(), job: j[0], health: h[0], bag: b[0], score: j[1] + h[1] + b[1] + rand(2) };
}
export const describe = (d: Dossier) => `${d.name}: ${d.job}, ${d.health.toLowerCase()}, ${d.bag.toLowerCase()} — польза ${d.score}`;
