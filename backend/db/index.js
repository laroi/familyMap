const neo4j = require('neo4j-driver');

const driver = neo4j.driver('bolt+s://1d36ddc3.databases.neo4j.io', neo4j.auth.basic('neo4j', 'ULJCpd9EngM-VtT6kbd09JS0B3acima_3vryIYd2ywk'));
//const session = driver.session();

module.exports = { driver };