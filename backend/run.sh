docker stop familymapbackend && docker rm familymapbackend
docker run -dit --net=host -v /opt/familyMap/public:/opt/app/public -p 3005:3005 --name familymapbackend familymap/backend
