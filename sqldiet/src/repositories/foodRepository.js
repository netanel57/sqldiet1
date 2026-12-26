// All SQL that reads the food tables lives here.
const db = require('../db');

const KCAL = 1008;
const PROTEIN = 1003;

// Product search for one user.
// FULLTEXT match on the name, minus products with a tag the user avoids
// and products whose name or ingredients contain one of the user's disliked keywords.
// `booleanQuery` is a MATCH ... AGAINST boolean-mode string built by the service (e.g. '+greek* +yogurt*').
// Every result contains all the words, so shorter names come first: they are the plain products
// (FULLTEXT relevance would favor USDA names that repeat a word, like 'BANANA, BANANA').
async function searchForUser(userId, booleanQuery, limit) {
  return db.query(
    `SELECT f.food_id, f.name, b.name AS brand, f.serving_g, f.household_serving,
            kcal.amount_per_100g AS kcal_per_100g,
            prot.amount_per_100g AS protein_per_100g
     FROM food f
     JOIN food_nutrient kcal ON kcal.food_id = f.food_id AND kcal.nutrient_id = ${KCAL}
     JOIN food_nutrient prot ON prot.food_id = f.food_id AND prot.nutrient_id = ${PROTEIN}
     LEFT JOIN brand b       ON b.brand_id = f.brand_id
     WHERE MATCH (f.name) AGAINST (? IN BOOLEAN MODE)
       AND NOT EXISTS (SELECT 1
                       FROM food_tag ft
                       JOIN user_avoided_tag ua ON ua.tag_id = ft.tag_id
                       WHERE ft.food_id = f.food_id AND ua.user_id = ?)
       AND NOT EXISTS (SELECT 1
                       FROM user_disliked_keyword dk
                       WHERE dk.user_id = ?
                         AND (f.name LIKE CONCAT('%', dk.keyword, '%')
                              OR f.ingredients LIKE CONCAT('%', dk.keyword, '%')))
     ORDER BY CHAR_LENGTH(f.name), f.food_id
     LIMIT ${Number(limit)}`,
    [booleanQuery, userId, userId]
  );
}

// The ready-to-eat categories with the most products, for the brand comparison list
async function getBigCategories() {
  return db.query(
    `SELECT c.category_id, c.name, COUNT(*) AS products
     FROM category c
     JOIN food f ON f.category_id = c.category_id
     WHERE c.suitable_meal <> 'other'
     GROUP BY c.category_id, c.name
     ORDER BY products DESC
     LIMIT 15`
  );
}

// Brand comparison in one category: the 5 brands with the most protein, out of the brands
// above the category average. Brands with fewer than 10 products are left out,
// so one unusual product cannot win.
async function compareBrands(categoryId) {
  return db.query(
    `WITH product AS (
       SELECT f.brand_id, prot.amount_per_100g AS protein
       FROM food f
       JOIN food_nutrient prot ON prot.food_id = f.food_id AND prot.nutrient_id = ${PROTEIN}
       WHERE f.category_id = ?
     ),
     category_avg AS (
       SELECT AVG(protein) AS protein FROM product
     )
     SELECT b.name AS brand,
            COUNT(*)                 AS products,
            ROUND(AVG(p.protein), 1) AS brand_protein,
            ROUND(ca.protein, 1)     AS category_protein
     FROM product p
     JOIN brand b ON b.brand_id = p.brand_id
     CROSS JOIN category_avg ca
     GROUP BY b.brand_id, b.name, ca.protein
     HAVING COUNT(*) >= 10 AND AVG(p.protein) > ca.protein
     ORDER BY AVG(p.protein) DESC
     LIMIT 5`,
    [categoryId]
  );
}

module.exports = { searchForUser, getBigCategories, compareBrands };
