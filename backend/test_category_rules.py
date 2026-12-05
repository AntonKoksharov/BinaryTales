import unittest

from app.services.category_rules import guess_expense_category


EXAMPLES = [
    ("Оплата в ПЯТЁРОЧКЕ №301", "Продукты"),
    ("Продукты на неделю", "Продукты"),
    ("ВкусВилл Москва", "Продукты"),
    ("Лента 242", "Продукты"),
    ("Поездка на Яндекс.Go", "Транспорт"),
    ("Пополнение карты Тройка", "Транспорт"),
    ("АЗС 395", "Транспорт"),
    ("Автобус до дома", "Транспорт"),
    ("Кофе с собой", "Кафе и рестораны"),
    ("Вкусно — и точка", "Кафе и рестораны"),
    ("Пицца с друзьями", "Кафе и рестораны"),
    ("Заказ Яндекс.Еда", "Кафе и рестораны"),
    ("Оплата ЖКХ за декабрь", "ЖКХ и аренда"),
    ("Аренда квартиры за месяц", "ЖКХ и аренда"),
    ("Счёт за отопление", "ЖКХ и аренда"),
    ("МУП Водоканал", "ЖКХ и аренда"),
    ("Билеты на концерт", "Развлечения"),
    ("Кино и попкорн", "Развлечения"),
    ("Пополнение Steam", "Развлечения"),
    ("Выставка в субботу", "Развлечения"),
    ("Автопродление — Яндекс Плюс", "Подписки"),
    ("Подписка на месяц", "Подписки"),
    ("ВК Музыка", "Подписки"),
    ("Spotify Premium", "Подписки"),
    ("Аптека 36,6", "Здоровье"),
    ("Анализы крови", "Здоровье"),
    ("Стоматолог, приём", "Здоровье"),
    ("Инвитро лаборатория", "Здоровье"),
    ("Зимняя куртка", "Одежда и обувь"),
    ("Kari ТЦ Галерея", "Одежда и обувь"),
    ("Джинсы на осень", "Одежда и обувь"),
    ("Заказ Lamoda", "Одежда и обувь"),
    ("Парковка у офиса", "Транспорт"),
    ("Молоко и хлеб", "Продукты"),
    ("Квартплата", "ЖКХ и аренда"),
    ("Пополнение транспортной карты", "Транспорт"),
    ("Оплата услуг, квитанция №421", None),
    ("Такси и кофе", None),
    ("Аптекарский переулок", None),
    ("", None),
]


class CategoryRulesTest(unittest.TestCase):
    def test_coverage_and_accuracy_on_synthetic_descriptions(self):
        predictions = [guess_expense_category(text) for text, _ in EXAMPLES]
        assigned = sum(prediction is not None for prediction in predictions)
        correct = sum(
            prediction is not None and prediction == expected
            for prediction, (_, expected) in zip(predictions, EXAMPLES)
        )
        print(f"Покрытие: {assigned}/{len(EXAMPLES)}. Верные среди назначенных: {correct}/{assigned}.")
        self.assertGreaterEqual(assigned / len(EXAMPLES), 0.8)
        self.assertEqual(correct, assigned)

    def test_unclear_descriptions_are_not_classified(self):
        for text in ("Такси и кофе", "Аптекарский переулок", ""):
            with self.subTest(text=text):
                self.assertIsNone(guess_expense_category(text))


if __name__ == "__main__":
    unittest.main()
